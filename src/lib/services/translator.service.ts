export interface TranslateArticleInput {
  title: string;
  content: string;
}

export interface TranslateArticleResult {
  ok: boolean;
  titleEn?: string;
  contentEn?: string;
  provider?: "openai" | "libretranslate" | "gtx";
  error?: string;
}

export interface TranslatorDeps {
  fetchFn?: typeof fetch;
  env?: NodeJS.ProcessEnv;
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

  const title = input.title.trim();
  const content = input.content.trim();
  if (!title || !content) {
    return {
      ok: false,
      error: "Judul dan Rincian Indonesia harus diisi sebelum diterjemahkan.",
    };
  }

  const openaiKey = env.OPENAI_API_KEY?.trim();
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
    // Fall through to error message
  }

  return {
    ok: false,
    error:
      "Layanan terjemahan otomatis sedang tidak terjangkau. Silakan isi atau sunting teks English secara manual.",
  };
}
