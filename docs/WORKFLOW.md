# Daily workflow guide

## 1. Sources
**Sources → Add source.** Enter the Page name and its Facebook URL. Duplicates are rejected even if the URL differs in `m.`/`www.`, tracking parameters or letter case. Deactivate a source to hide it from the collector without losing its posts.

## 2. Collect posts
**Collect post** (top bar) has two tabs.

### Automatic (from a Page) — default
Needs the FCA Collector Chrome extension, installed once (see [extension/README.md](../extension/README.md)) in the Chrome profile where you are logged in to Facebook.

1. Paste the **Facebook Page URL** (e.g. `https://www.facebook.com/fabulasreais`) and choose the **number of posts**.
2. Click **Start collecting**. A Facebook tab opens on the Page's **Photos** tab ("See all photos"); the extension opens the first photo and steps through the viewer with its **next** arrow; each photo shows the full caption and the comments side by side. Photos already collected are passed over without being read. When the viewer comes back to the first photo (or has no next one) the run ends and its message says so, e.g. "went through all 120 photo(s) of the Page (80 already collected, 3 without an article link). No more new posts." If the Photos tab shows no post photos, the extension reads the Page feed instead. Posts collected before are skipped: same post, same article link, same caption (emoji, spacing and links ignored) or the same picture (matched by a perceptual hash, so a re-compressed or resized copy still counts). Caption and link are checked before any image is downloaded. The article link must also still open: a domain that no longer exists, a page that is gone (404/410), a server error (5xx), no answer, or a redirect to a different website counts as dead. When the comments contain several links the first working one is kept; a post with only dead links is skipped (or kept without a link when **Only posts with a news article link** is off).
3. For each post it first expands "See more" and looks for the news article link in the comments (loading more comments if needed). With **Only posts with a news article link** ticked (default), posts without a link are skipped and the extension reads further down the Page until it has the number you asked for. Kept posts are saved with the full caption, the full-size images and the article link (an article draft is created). The Page is added to **Sources** automatically.
4. Each caption is translated (into the language and with the translator chosen for the run) as soon as its post arrives, `TRANSLATE_CONCURRENCY` posts at a time (default 2: caption and WordPress article of each post together; the others wait in line), while the extension keeps collecting. Open a post to see the result.

**Recent runs** shows progress (e.g. 3/5) and a **Stop** button. Keep the Facebook tab open until the run ends; it closes by itself.

## 3. Translate the caption
**Translation Manager → Caption to translate → Open.**

- **Translate** creates version 1 with Chrome's built-in translator; **Translate again** creates a new version. Every version can be edited before approval.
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

## 6. Publish the articles on WordPress (automatic)
1. **WordPress tab**: enter the site address, username and password, then **Log in & save** (checked before saving). If the login page has a CAPTCHA or two-factor login, use an *Application Password* (WordPress → Users → Profile → Application Passwords).
2. **Collect tab**: keep **Publish each article on WordPress** ticked (needs *Only posts with a news article link*) and start the run.
3. For every collected post, in the background: open its news link → read the title and text → translate them with the run's translator into the run's language → publish on WordPress with the first image as featured image.
4. The new links appear under the run (*WordPress · n/m published*), in the **WordPress** column of Collected Posts and on the post page. A failed post shows the reason and **Retry**; a post collected without publishing has **Translate & publish**.

## 7. Content package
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
| Translating caption / Caption to review | Chrome translating / draft waiting for approval |
| Video pending / Video ready | No ready video yet / at least one ready video |
| Article pending / to review / approved | Article track (skipped when a post has no article) |
| Package ready / Completed | Package built / published manually |
| Failed | The current step failed — retry it; nothing completed is lost |


## Chrome built-in translator

All translation is done by Chrome's own translator (Translator API, Chrome 138+), on this computer: free, no API key, no AI service. It translates closely to the original wording, so read the articles before relying on them.

- **Collection runs** (FCA Collector 1.7.0+): the extension opens a "Chrome translator" tab. After each post is uploaded it gets the article text from the app, translates the caption, title and text in that tab, and sends them back; the app saves the caption translation and publishes the article on WordPress. The first time a language is used Chrome downloads it, and it only does that after a click: the translator tab comes to the front with a button, and the run continues after the click.
- **Post page**: Retry / Translate & publish and the caption translation run Chrome's translator in the page itself (a click there is enough for the download).


## Resuming a Page where the last run stopped

Each source remembers where its photo walk got to: the newest photo already gone through and the furthest one reached. The next run on the same Page first takes the photos added since (from the first photo down to that newest one), then opens the furthest photo directly and goes on from there, instead of stepping through every older photo again. Once a run has been through all photos of the Page, later runs only look at the new ones. **Sources → Start over** (↺) forgets the marks.
