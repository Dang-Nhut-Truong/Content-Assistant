# Scheduling Facebook posts with Meta Business Suite

The app does not post to Facebook. The browser extension fills Meta Business Suite's bulk tools for
you, and **you** check everything and press **Đăng** (Post) there. Facebook then holds the scheduled
posts and publishes them on time, even when this computer is off.

## Setup

1. **Pages**: in the **Facebook** tab → *Facebook Pages*, add each Page: its name and its `asset_id` (open the Page
   in Business Suite; it is the number after `asset_id=` in the address; pasting the whole address works).
   The optional *Account* field is a note for you (which Facebook account / Edge profile manages it).
2. **Browser**: install the extension (version 2.0.0+) in the browser you post from
   (Edge: `edge://extensions` → *Developer mode* → *Load unpacked* → the `extension` folder).
   With several Facebook accounts, use one browser profile per account, each with the extension.
   The extension never logs in and never switches accounts.
3. **Posting times**: `FB_PHOTO_SLOTS` (default `03:05,13:05,23:05`) and `FB_VIDEO_SLOTS` (default
   `00:05,08:05,11:05,19:05`) in `backend/.env`, Vietnam time. They are only suggestions: each Page has
   its own, and you can change any time before filling.

## Use it

1. **Facebook** tab → *Photo posts* or *Videos*.
2. Pick the Page, tick posts. Each gets the next free time; change any of them in its date/time box.
3. **Fill Business Suite** opens the Page's bulk tool in a new tab and fills it: for photos one row per
   post (image, caption, time), for videos all files at once, then each description and time.
4. Check the tab (a panel at the top right lists what was filled and any problem), press **Đăng**.
5. Back in the app, press **I posted them**: the times are then taken for the next posts.
6. Once a post is live, add its comment (the WordPress link through `l.facebook.com/l.php?u=…`):
   *Copy comment* under *Live* in the Facebook tab, or in the panel.

Times you schedule yourself in Business Suite are not known to the app.
