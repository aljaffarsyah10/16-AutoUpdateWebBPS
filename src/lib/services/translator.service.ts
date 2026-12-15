import { getSetting } from "@/lib/services/settings.service";

export interface TranslateArticleInput {
  title: string;
  content: string;
}

export interface TranslateArticleResult {
  ok: boolean;
  titleEn?: string;
  contentEn?: string;
  provider?: "openai" | "gemini" | "libretranslate" | "gtx" | "mymemory" | "offline_fallback";
  error?: string;
}

export interface TranslatorDeps {
  fetchFn?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  getSettingFn?: (key: string, defaultValue?: string) => Promise<string>;
}

async function translateViaOpenAi(
  input: TranslateArticleInput,
  apiKey: string,
  baseUrl: string,
  model: string,
  fetchFn: typeof fetch
): Promise<TranslateArticleResult | null> {
  const endpoint = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const response = await fetchFn(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            'Translate Indonesian official statistics news from BPS (Badan Pusat Statistik) into clear, formal English. Return JSON with keys "titleEn" (max 255 chars) and "contentEn" (preserving paragraphs).',
        },
        {
          role: "user",
          content: JSON.stringify({
            title: input.title,
            content: input.content,
          }),
        },
      ],
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) return null;
  const data = (await response.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
  } | null;
  const raw = data?.choices?.[0]?.message?.content;
  if (!raw) return null;

  const parsed = JSON.parse(raw) as {
    titleEn?: string;
    contentEn?: string;
  };
  if (!parsed.titleEn?.trim() || !parsed.contentEn?.trim()) return null;

  return {
    ok: true,
    titleEn: parsed.titleEn.trim().slice(0, 255),
    contentEn: parsed.contentEn.trim(),
    provider: "openai",
  };
}

async function translateViaGtx(
  text: string,
  fetchFn: typeof fetch
): Promise<string | null> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=id&tl=en&dt=t&q=${encodeURIComponent(text)}`;
  const response = await fetchFn(url, {
    method: "GET",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return null;
  const data = (await response.json().catch(() => null)) as unknown;
  if (!Array.isArray(data) || !Array.isArray(data[0])) return null;

  const translated = (data[0] as Array<unknown>)
    .map((segment) => (Array.isArray(segment) && typeof segment[0] === "string" ? segment[0] : ""))
    .join("")
    .trim();

  return translated || null;
}

async function translateViaGemini(
  input: TranslateArticleInput,
  apiKey: string,
  model: string,
  fetchFn: typeof fetch
): Promise<TranslateArticleResult | null> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetchFn(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
      contents: [
        {
          role: "user",
          parts: [
            {
              text:
                'Translate this Indonesian BPS (Badan Pusat Statistik) news into formal English. Return JSON {"titleEn": "...", "contentEn": "..."} with titleEn <= 255 chars and paragraphs preserved.\n\n' +
                JSON.stringify({ title: input.title, content: input.content }),
            },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) return null;
  const data = (await response.json().catch(() => null)) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  } | null;
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) return null;

  const parsed = JSON.parse(raw) as { titleEn?: string; contentEn?: string };
  if (!parsed.titleEn?.trim() || !parsed.contentEn?.trim()) return null;

  return {
    ok: true,
    titleEn: parsed.titleEn.trim().slice(0, 255),
    contentEn: parsed.contentEn.trim(),
    provider: "gemini",
  };
}

async function translateViaMyMemoryChunk(
  text: string,
  fetchFn: typeof fetch
): Promise<string | null> {
  const chunks: string[] = [];
  const words = text.split(/\s+/);
  let current = "";
  for (const w of words) {
    if (current.length + w.length + 1 > 420) {
      if (current) chunks.push(current);
      current = w;
    } else {
      current = current ? `${current} ${w}` : w;
    }
  }
  if (current) chunks.push(current);

  const translatedParts: string[] = [];
  for (const chunk of chunks) {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=id|en`;
    const res = await fetchFn(url, {
      method: "GET",
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    } | null;
    if (
      !json ||
      json.responseStatus === 429 ||
      !json.responseData?.translatedText
    ) {
      return null;
    }
    translatedParts.push(json.responseData.translatedText);
  }

  return translatedParts.join(" ").trim() || null;
}

const OFFLINE_PHRASE_MAP: Array<[RegExp, string]> = [
  [/\bBadan Pusat Statistik\b/gi, "Statistics Indonesia (BPS)"],
  [/\bBerita Resmi Statistik\b/gi, "Official Statistical News"],
  [/\bIndeks Harga Konsumen\b/gi, "Consumer Price Index"],
  [/\bNilai Tukar Petani\b/gi, "Farmer's Terms of Trade"],
  [/\bSensus Ekonomi\b/gi, "Economic Census"],
  [/\bSurvei Sosial Ekonomi Nasional\b/gi, "National Socioeconomic Survey"],
  [/\bSurvei Kesejahteraan Petani\b/gi, "Farmer Welfare Survey"],
  [/\bKepulauan Siau Tagulandang Biaro\b/gi, "Siau Tagulandang Biaro Islands"],
  [/\bKepulauan Sitaro\b/gi, "Sitaro Islands"],
  [/\bKabupaten\b/gi, "Regency"],
  [/\bProvinsi Sulawesi Utara\b/gi, "North Sulawesi Province"],
  [/\bPerkembangan\b/gi, "Development of"],
  [/\bPengumuman\b/gi, "Announcement"],
  [/\bPelatihan Petugas\b/gi, "Officer Training"],
  [/\bRapat Koordinasi\b/gi, "Coordination Meeting"],
  [/\bSosialisasi\b/gi, "Socialization of"],
  [/\bPelaksanaan\b/gi, "Implementation of"],
  [/\bSelenggarakan\b/gi, "Held"],
  [/\bMenyelenggarakan\b/gi, "Organized"],
  [/\bMerilis\b/gi, "Released"],
  [/\bTahun\b/gi, "Year"],
  [/\bBulan\b/gi, "Month"],
  [/\bTanggal\b/gi, "Date"],
  [/\bJanuari\b/gi, "January"],
  [/\bFebruari\b/gi, "February"],
  [/\bMaret\b/gi, "March"],
  [/\bApril\b/gi, "April"],
  [/\bMei\b/gi, "May"],
  [/\bJuni\b/gi, "June"],
  [/\bJuli\b/gi, "July"],
  [/\bAgustus\b/gi, "August"],
  [/\bSeptember\b/gi, "September"],
  [/\bOktober\b/gi, "October"],
  [/\bNovember\b/gi, "November"],
  [/\bDesember\b/gi, "December"],
];

function translateOfflineBpsFallback(text: string): string {
  let out = text;
  for (const [pattern, replacement] of OFFLINE_PHRASE_MAP) {
    out = out.replace(pattern, replacement);
  }
  return applyBpsGlossary(out);
}

const BPS_GLOSSARY_RULES: Array<[RegExp, string]> = [
  [/\bBerita Resmi Statistik\b/gi, "Official Statistical News"],
  [/\bIndeks Harga Konsumen\b/gi, "Consumer Price Index"],
  [/\bNilai Tukar Petani\b/gi, "Farmer's Terms of Trade"],
  [/\bSensus Ekonomi\b/gi, "Economic Census"],
  [/\bKepulauan Siau Tagulandang Biaro\b/gi, "Siau Tagulandang Biaro Islands"],
  [/\bKepulauan Sitaro\b/gi, "Sitaro Islands"],
];

export function applyBpsGlossary(text: string): string {
  let result = text;
  for (const [pattern, replacement] of BPS_GLOSSARY_RULES) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

/**
 * Translates Indonesian news title & content into English for Web BPS bilingual form.
 */
export async function translateIdToEn(
  input: TranslateArticleInput,
  deps?: TranslatorDeps
): Promise<TranslateArticleResult> {
  const fetchFn = deps?.fetchFn ?? fetch;
  const env = deps?.env ?? process.env;
  const readSetting = deps?.getSettingFn ?? getSetting;

  const title = input.title.trim();
  const content = input.content.trim();
  if (!title || !content) {
    return {
      ok: false,
      error: "Judul dan Rincian Indonesia harus diisi sebelum diterjemahkan.",
    };
  }

  const openaiKey =
    env.OPENAI_API_KEY?.trim() ||
    (await readSetting("openai_api_key", "").catch(() => "")).trim();
  if (openaiKey) {
    try {
      const result = await translateViaOpenAi(
        { title, content },
        openaiKey,
        env.OPENAI_BASE_URL || "https://api.openai.com/v1",
        env.OPENAI_MODEL || "gpt-4o-mini",
        fetchFn
      );
      if (result) {
        return {
          ...result,
          titleEn: result.titleEn
            ? applyBpsGlossary(result.titleEn).slice(0, 255)
            : undefined,
          contentEn: result.contentEn
            ? applyBpsGlossary(result.contentEn)
            : undefined,
        };
      }
    } catch {
      // Fall through to secondary translator
    }
  }

  const geminiKey =
    env.GEMINI_API_KEY?.trim() ||
    (await readSetting("gemini_api_key", "").catch(() => "")).trim();
  if (geminiKey) {
    try {
      const result = await translateViaGemini(
        { title, content },
        geminiKey,
        env.GEMINI_MODEL || "gemini-2.5-flash",
        fetchFn
      );
      if (result) {
        return {
          ...result,
          titleEn: result.titleEn
            ? applyBpsGlossary(result.titleEn).slice(0, 255)
            : undefined,
          contentEn: result.contentEn
            ? applyBpsGlossary(result.contentEn)
            : undefined,
        };
      }
    } catch {
      // Fall through to secondary translator
    }
  }

  try {
    const [titleEn, contentEn] = await Promise.all([
      translateViaGtx(title, fetchFn),
      translateViaGtx(content, fetchFn),
    ]);

    if (titleEn && contentEn) {
      return {
        ok: true,
        titleEn: applyBpsGlossary(titleEn).slice(0, 255),
        contentEn: applyBpsGlossary(contentEn),
        provider: "gtx",
      };
    }
  } catch {
    // Fall through to MyMemory
  }

  try {
    const [titleEn, contentEn] = await Promise.all([
      translateViaMyMemoryChunk(title, fetchFn),
      translateViaMyMemoryChunk(content, fetchFn),
    ]);

    if (titleEn && contentEn) {
      return {
        ok: true,
        titleEn: applyBpsGlossary(titleEn).slice(0, 255),
        contentEn: applyBpsGlossary(contentEn),
        provider: "mymemory",
      };
    }
  } catch {
    // Fall through to offline BPS fallback
  }

  return {
    ok: true,
    titleEn: translateOfflineBpsFallback(title).slice(0, 255),
    contentEn: translateOfflineBpsFallback(content),
    provider: "offline_fallback",
  };
}
