# FCA Collector (Chrome extension)

The extension behind **Collect posts → Automatic (from a Page)**. You give the app a Facebook Page URL and a number of posts. The extension then opens that Page in your own Chrome, where you are already logged in to Facebook, and collects the newest posts you have not collected yet.

It works from the Page's **Photos** tab ("See all photos"): each post photo there opens a viewer that shows the full-size image, the post caption and the comments together, so one page load per post is enough. The extension opens the first photo and presses the viewer's next arrow photo by photo, passing over those already collected, until it has enough posts or has been through every photo; then it tells the app how far it went. Pages whose Photos tab shows no post photos are read from the feed instead.

For each post it saves:

- the full caption, after expanding "See more", with emoji kept
- the images at full size, read from each photo's own page
- the article link: first from the Page's own comment, then from any comment, then from the caption (it loads more comments once if none is found). When the run asks for it (the default), posts without an article link are skipped before any image is downloaded.

Captions and news articles are translated to Finnish by Chrome's built-in translator (see below).

## Install (once)

1. Open `chrome://extensions` in the Chrome profile where you are logged in to Facebook.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose this `extension` folder.
4. Reload the app. The Collect posts page should show "FCA Collector … is installed".

After changing files in this folder, click the reload icon on the extension card in `chrome://extensions`.

## How it works

| File | Role |
| --- | --- |
| `bridge.js` | Content script on `localhost` only. It tells the app the extension is installed and passes "start" requests to the background worker. |
| `background.js` | Runs one collection at a time: it opens the Page tab, scrolls, opens each post and its photos, downloads the images and uploads every post to the app. |
| `facebook.js` | Injected only into the tab the extension opened. It reads post links, captions, images and comment links from the page. |

Each run has a one-off token, created by the app and sent to the extension through the page. The extension sends it as `X-Collect-Token` to `/api/ext/jobs/:id/*`. It never sees your app login or your Facebook cookies. When you press **Stop** in the app, the next request is refused and the run ends.

## Limits

- The extension only reads what Facebook shows you. If you are logged out, Facebook shows a single post, and the run ends with a message asking you to log in.
- Multi-photo posts: Facebook shows up to about 5 photos in a post (the rest sit behind a "+N" tile). Only those visible photos are collected.
- Facebook changes its page markup often. If captions, images or links stop coming through, update the selectors in `facebook.js`.
- Runs go at a human pace, a few seconds per page, so 10 posts take about 1–2 minutes.
- Automated collection is against Facebook's Terms of Service. Use it at a modest volume with an account you accept that risk for, and only republish content you have permission to use.


## Chrome built-in translator

When the run's translator is **Chrome built-in translator**, the extension opens its own "Chrome translator" tab (translator.html) and translates each collected post there with Chrome's Translator API, then sends the translations to the app. The first time a language is used, click the button in that tab once so Chrome can download it.


## Going on from the last run

The app remembers, per Page, the newest photo already gone through and the furthest one reached (`/ext/jobs/:id/mark`). A new run takes the new photos first, then opens the furthest photo directly and continues from there.
