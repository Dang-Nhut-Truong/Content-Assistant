# Daily workflow guide

## 1. Sources
**Sources → Add source.** Enter the Page name and its Facebook URL. Duplicates are rejected even if the URL differs in `m.`/`www.`, tracking parameters or letter case. Deactivate a source to hide it from the collector without losing its posts.

## 2. Collect a post
**Collect post** (top bar).

1. Choose the source and click **Open page** — Facebook opens in a new tab.
2. Find the post, right-click its timestamp → *Copy link*, paste it into **Facebook post URL**. The app tells you immediately if the post was already collected and auto-selects the matching source.
3. Copy the caption into **Original caption** and choose its language.
4. Save the AI images from the post and drag them into the image area (or paste with Ctrl+V).
5. Paste the **related article URL** (usually in the first comment). An article draft is created automatically.

**Bookmarklet (faster):** drag the *Collect to FCA* button (in the collector sidebar) to your bookmarks bar. On a Facebook post, select the caption text and click the bookmark: the collector opens with URL and caption filled in.

## 3. Translate the caption
**Translation Manager → Caption to translate → Open.**

- **Translate** creates version 1 with the configured AI provider; **Regenerate** creates a new version (optionally with instructions such as "shorter" or "keep the hashtags").
- Edit the Finnish text on the right, then **Approve**. Only approved captions go into packages.
- **Reject** keeps a version in history but never uses it. **Write manually** stores your own translation as a new version.

## 4. Generate the video (Google Flow)
**Video Generator → open the post.**

1. Select an image (preview + **Download image**).
2. Pick a prompt template and adjust the prompt; **Copy prompt**.
3. **Open Google Flow** — a generation record is created (status *Generating*).
4. In Flow: upload the image, paste the prompt, generate, download the MP4.
5. Drop the MP4 onto the generation card → status *Ready*. The first ready video is selected for the package; use **Use in package** to switch.
6. If Flow fails, click **Mark failed** and start a new generation — earlier ready videos are kept.

Manage reusable prompts in **Video Generator → Prompt templates**.

## 5. Article
**Article Manager → open the article.**

1. Set **Usage permission**. *Summary only* forces summary mode; *Not permitted* blocks translation and approval.
2. **Fetch metadata** loads title and publisher. If you are allowed to reuse the text, tick the permission box and **Extract article text**, or paste the text manually.
3. **Save**, then **Translate / review**: choose *Full translation*, *Editorial rewrite* or *Finnish summary*.
4. Edit the Finnish title/content, SEO title, meta description and slug; add categories, tags, featured image and attribution.
5. **Preview**, then **Approve**.

## 6. Content package
**Content Packages → Ready to package → Build package.**

The package page contains everything for manual publishing:

- **Download video** → upload to Facebook.
- **Copy caption** → paste as the video description.
- **Copy title / Copy content** → paste into WordPress (content is copied as rich text with a plain-text fallback).
- Links to the original Facebook post and article.
- **Export ZIP** → `video.mp4`, `caption-fi.txt`, `article-fi.html`, `article-fi.txt`, `links.txt`, `metadata.json`.

After publishing, click **Mark as completed**. If you change the approved caption or article later, the package shows *Refresh package*.

## Statuses

| Status | Meaning |
|---|---|
| Collected | Post saved, caption not translated |
| Translating caption / Caption to review | AI running / draft waiting for approval |
| Video pending / Video ready | No ready video yet / at least one ready video |
| Article pending / to review / approved | Article track (skipped when a post has no article) |
| Package ready / Completed | Package built / published manually |
| Failed | The current step failed — retry it; nothing completed is lost |
