/** localStorage key of the WordPress site chosen last. */
export const WP_SITE_KEY = 'fca.wpSite';

/** Collect form: also make a video on Google Flow for each post. */
export const MAKE_VIDEOS_KEY = 'fca.collect.makeVideos';

/** sessionStorage: post ids picked by the Assistant, shown by Collected Posts (?picked=1). */
export const PICKED_POSTS_KEY = 'fca.pickedPosts';

/** localStorage: the Assistant conversation (Gemini history + what is shown). */
export const ASSISTANT_CHAT_KEY = 'fca.assistant.chat';

/** sessionStorage: the user's selection on the picked list, so a reload keeps it. */
export const PICKED_SELECTION_KEY = 'fca.pickedPosts.selection';

/** localStorage: how many videos Google Flow makes at once (1, 2 or 3), each in its own window. */
export const VIDEO_PARALLEL_KEY = 'fca.video.parallel';
