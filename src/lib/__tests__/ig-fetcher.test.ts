import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeFetchDiagnostics,
  extractDomPostMediaUrls,
  extractPostsFromIgPayload,
  extractPostsFromScriptTexts,
  isCroppedOrThumbnailUrl,
  parseSrcset,
  selectBestImageCandidate,
  selectBestUrlFromDomImage,
} from "@/lib/adapters/ig-fetcher";

describe("ig-fetcher: image candidate resolution selection", () => {
  it("detects Instagram square crop and thumbnail URL patterns", () => {
    assert.equal(
      isCroppedOrThumbnailUrl(
        "https://scontent.cdninstagram.com/v/t51.29350-15/s640x640/img_640.jpg"
      ),
      true
    );
    assert.equal(
      isCroppedOrThumbnailUrl(
        "https://scontent.cdninstagram.com/v/t51.29350-15/e35/c0.135.1080.1080a/img_crop.jpg"
      ),
      true
    );
    assert.equal(
      isCroppedOrThumbnailUrl(
        "https://scontent.cdninstagram.com/v/t51.29350-15/img_1080x1350.jpg?stp=dst-jpg_e35_s640x640_tt6"
      ),
      true
    );
    assert.equal(
      isCroppedOrThumbnailUrl(
        "https://scontent.cdninstagram.com/v/t51.29350-15/img.jpg?stp=s640x640_tt6"
      ),
      true
    );
    assert.equal(
      isCroppedOrThumbnailUrl(
        "https://scontent.cdninstagram.com/v/t51.29350-15/img.jpg?stp=c0.135.1080.1080a"
      ),
      true
    );
    assert.equal(
      isCroppedOrThumbnailUrl(
        "https://scontent.cdninstagram.com/v/t51.29350-15/480123456_1080x1350.jpg?stp=dst-jpg_e35_p1080x1080_tt6"
      ),
      false
    );
  });

  it("picks largest uncropped candidate from image_versions2.candidates over thumbnail_src and display_url", () => {
    const selected = selectBestImageCandidate({
      candidates: [
        {
          url: "https://scontent.cdninstagram.com/v/s640x640/small_640.jpg",
          width: 640,
          height: 640,
        },
        {
          url: "https://scontent.cdninstagram.com/v/full_1080x1350.jpg",
          width: 1080,
          height: 1350,
        },
        {
          url: "https://scontent.cdninstagram.com/v/medium_750x937.jpg",
          width: 750,
          height: 937,
        },
      ],
      displayUrl: "https://scontent.cdninstagram.com/v/s640x640/display_640.jpg",
      thumbnailSrc: "https://scontent.cdninstagram.com/v/s640x640/thumb_640.jpg",
    });

    assert.equal(
      selected,
      "https://scontent.cdninstagram.com/v/full_1080x1350.jpg"
    );
  });

  it("picks largest candidate from display_resources when image_versions2 is absent", () => {
    const selected = selectBestImageCandidate({
      displayResources: [
        {
          src: "https://scontent.cdninstagram.com/v/res_640.jpg",
          config_width: 640,
          config_height: 800,
        },
        {
          src: "https://scontent.cdninstagram.com/v/res_1080.jpg",
          config_width: 1080,
          config_height: 1350,
        },
      ],
      displayUrl: "https://scontent.cdninstagram.com/v/res_640.jpg",
      thumbnailSrc: "https://scontent.cdninstagram.com/v/s640x640/thumb.jpg",
    });

    assert.equal(selected, "https://scontent.cdninstagram.com/v/res_1080.jpg");
  });

  it("prefers uncropped candidate over cropped candidate of equal or smaller area", () => {
    const selected = selectBestImageCandidate({
      candidates: [
        {
          url: "https://scontent.cdninstagram.com/v/e35/c0.135.1080.1080a/cropped_1080.jpg",
          width: 1080,
          height: 1080,
        },
        {
          url: "https://scontent.cdninstagram.com/v/e35/full_1080.jpg",
          width: 1080,
          height: 1080,
        },
      ],
    });

    assert.equal(selected, "https://scontent.cdninstagram.com/v/e35/full_1080.jpg");
  });
});

describe("ig-fetcher: srcset & DOM image extraction", () => {
  it("parses srcset descriptors and returns descending widths", () => {
    const parsed = parseSrcset(
      "https://cdn.example.com/a_640.jpg?a=1,2 640w, https://cdn.example.com/a_1080.jpg 1080w, https://cdn.example.com/a_750.jpg 750w"
    );
    assert.deepEqual(parsed, [
      { url: "https://cdn.example.com/a_1080.jpg", width: 1080 },
      { url: "https://cdn.example.com/a_750.jpg", width: 750 },
      { url: "https://cdn.example.com/a_640.jpg?a=1,2", width: 640 },
    ]);
  });

  it("selects highest-resolution uncropped URL from DOM img srcset and skips avatars", () => {
    const avatarUrl = selectBestUrlFromDomImage({
      src: "https://scontent.cdninstagram.com/v/s150x150/avatar.jpg",
      alt: "bps_sitaro's profile picture",
      naturalWidth: 150,
      naturalHeight: 150,
    });
    assert.equal(avatarUrl, null);

    const bestPostUrl = selectBestUrlFromDomImage({
      src: "https://scontent.cdninstagram.com/v/s640x640/post_640.jpg",
      srcset:
        "https://scontent.cdninstagram.com/v/s640x640/post_640.jpg 640w, https://scontent.cdninstagram.com/v/post_1080x1350.jpg 1080w",
      alt: "Photo by BPS Sitaro",
      naturalWidth: 1080,
      naturalHeight: 1350,
    });
    assert.equal(
      bestPostUrl,
      "https://scontent.cdninstagram.com/v/post_1080x1350.jpg"
    );
  });

  it("avoids og:image 640x640 when full-res DOM content images exist, and falls back to og:image only when empty", () => {
    const urlsWithDom = extractDomPostMediaUrls({
      images: [
        {
          src: "https://scontent.cdninstagram.com/v/s150x150/avatar.jpg",
          alt: "Foto profil bps_sitaro",
          naturalWidth: 150,
          naturalHeight: 150,
        },
        {
          src: "https://scontent.cdninstagram.com/v/s640x640/slide1_640.jpg",
          srcset:
            "https://scontent.cdninstagram.com/v/s640x640/slide1_640.jpg 640w, https://scontent.cdninstagram.com/v/slide1_1080x1350.jpg 1080w",
          alt: "Infografis Inflasi",
          naturalWidth: 1080,
          naturalHeight: 1350,
        },
      ],
      metaImage: "https://scontent.cdninstagram.com/v/s640x640/og_640.jpg",
    });

    assert.deepEqual(urlsWithDom, [
      "https://scontent.cdninstagram.com/v/slide1_1080x1350.jpg",
    ]);

    const urlsFallbackOnly = extractDomPostMediaUrls({
      images: [
        {
          src: "https://scontent.cdninstagram.com/v/s150x150/avatar.jpg",
          isAvatarOrIcon: true,
        },
      ],
      metaImage: "https://scontent.cdninstagram.com/v/s640x640/og_640.jpg",
    });

    assert.deepEqual(urlsFallbackOnly, [
      "https://scontent.cdninstagram.com/v/s640x640/og_640.jpg",
    ]);
  });
});

describe("ig-fetcher: modern Instagram API & script JSON payload parsing", () => {
  it("parses xdt_api__v1__feed__user_timeline_graphql_connection with full-res IMAGE and CAROUSEL slides", () => {
    const payload = {
      data: {
        xdt_api__v1__feed__user_timeline_graphql_connection: {
          edges: [
            {
              node: {
                id: "350001_123",
                code: "C9FullImg01",
                media_type: 1,
                taken_at: 1765000000,
                caption: { text: "Rilis Inflasi Sitaro" },
                image_versions2: {
                  candidates: [
                    {
                      url: "https://scontent.cdninstagram.com/v/s640x640/single_640.jpg",
                      width: 640,
                      height: 640,
                    },
                    {
                      url: "https://scontent.cdninstagram.com/v/single_1080x1350.jpg",
                      width: 1080,
                      height: 1350,
                    },
                  ],
                },
              },
            },
            {
              node: {
                id: "350002_123",
                code: "C9Carousel02",
                media_type: 8,
                taken_at: 1765010000,
                caption: { text: "Carousel Infografis" },
                carousel_media: [
                  {
                    id: "350002_slide_1",
                    media_type: 1,
                    image_versions2: {
                      candidates: [
                        {
                          url: "https://scontent.cdninstagram.com/v/s640x640/slide1_640.jpg",
                          width: 640,
                          height: 640,
                        },
                        {
                          url: "https://scontent.cdninstagram.com/v/slide1_1440x1800.jpg",
                          width: 1440,
                          height: 1800,
                        },
                      ],
                    },
                  },
                  {
                    id: "350002_slide_2",
                    media_type: 1,
                    image_versions2: {
                      candidates: [
                        {
                          url: "https://scontent.cdninstagram.com/v/slide2_1080x1350.jpg",
                          width: 1080,
                          height: 1350,
                        },
                      ],
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    };

    const posts = extractPostsFromIgPayload(payload, false);
    assert.equal(posts.length, 2);

    assert.equal(posts[0].shortcode, "C9FullImg01");
    assert.equal(posts[0].mediaType, "IMAGE");
    assert.equal(posts[0].captionRaw, "Rilis Inflasi Sitaro");
    assert.deepEqual(posts[0].mediaUrls, [
      "https://scontent.cdninstagram.com/v/single_1080x1350.jpg",
    ]);

    assert.equal(posts[1].shortcode, "C9Carousel02");
    assert.equal(posts[1].mediaType, "CAROUSEL");
    assert.deepEqual(posts[1].mediaUrls, [
      "https://scontent.cdninstagram.com/v/slide1_1440x1800.jpg",
      "https://scontent.cdninstagram.com/v/slide2_1080x1350.jpg",
    ]);
  });

  it("parses nested <script type='application/json'> xdt_api__v1__media__shortcode__web_info payload", () => {
    const embeddedJson = JSON.stringify({
      require: [
        [
          "ScheduledServerJS",
          "handle",
          null,
          [
            {
              __bbox: {
                require: [],
                result: {
                  data: {
                    xdt_api__v1__media__shortcode__web_info: {
                      items: [
                        {
                          pk: "360001",
                          code: "C9ScriptPost",
                          media_type: 8,
                          taken_at: 1765100000,
                          caption: { text: "Dari embedded script" },
                          carousel_media: [
                            {
                              media_type: 1,
                              image_versions2: {
                                candidates: [
                                  {
                                    url: "https://scontent.cdninstagram.com/v/s640x640/s1_640.jpg",
                                    width: 640,
                                    height: 640,
                                  },
                                  {
                                    url: "https://scontent.cdninstagram.com/v/s1_1080x1350.jpg",
                                    width: 1080,
                                    height: 1350,
                                  },
                                ],
                              },
                            },
                            {
                              media_type: 1,
                              image_versions2: {
                                candidates: [
                                  {
                                    url: "https://scontent.cdninstagram.com/v/s2_1080x1350.jpg",
                                    width: 1080,
                                    height: 1350,
                                  },
                                ],
                              },
                            },
                          ],
                        },
                      ],
                    },
                  },
                },
              },
            },
          ],
        ],
      ],
    });

    const posts = extractPostsFromScriptTexts(
      ["not json", "{\"unrelated\":true}", embeddedJson],
      false
    );

    assert.equal(posts.length, 1);
    assert.equal(posts[0].shortcode, "C9ScriptPost");
    assert.equal(posts[0].mediaType, "CAROUSEL");
    assert.deepEqual(posts[0].mediaUrls, [
      "https://scontent.cdninstagram.com/v/s1_1080x1350.jpg",
      "https://scontent.cdninstagram.com/v/s2_1080x1350.jpg",
    ]);
  });
});

describe("ig-fetcher: computeFetchDiagnostics", () => {
  it("computes totalInterceptedCount, oldestFetchedAt, and newestFetchedAt", () => {
    const diag = computeFetchDiagnostics([
      { publishedAt: new Date("2026-12-07T08:00:00.000Z") },
      { publishedAt: new Date("2026-05-10T04:00:00.000Z") },
      { publishedAt: new Date("2026-09-15T12:00:00.000Z") },
    ]);

    assert.equal(diag.totalInterceptedCount, 3);
    assert.equal(diag.oldestFetchedAt?.toISOString(), "2026-05-10T04:00:00.000Z");
    assert.equal(diag.newestFetchedAt?.toISOString(), "2026-12-07T08:00:00.000Z");
  });

  it("returns nulls when posts list is empty", () => {
    const diag = computeFetchDiagnostics([]);
    assert.equal(diag.totalInterceptedCount, 0);
    assert.equal(diag.oldestFetchedAt, null);
    assert.equal(diag.newestFetchedAt, null);
  });
});
