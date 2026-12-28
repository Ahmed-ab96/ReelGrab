export type Language = 'en' | 'ckb';

const english = {
  brandTagline: 'VIDEO · AUDIO · YOURS',
  freeToUse: 'Free to use',
  headlineFirst: 'Keep the clips.',
  headlineSecond: 'Skip the clutter.',
  introduction:
    'Turn a public video link into a file you can keep. Save the video, or take just the audio.',
  videoLink: 'VIDEO LINK',
  urlPlaceholder: 'Paste a TikTok, Reel or Short link',
  paste: 'Paste',
  detectedSource: 'Detected source',
  worksWith: 'Works with',
  fetchingPreview: 'Fetching preview',
  getPreview: 'Get video preview',
  permissionNotice:
    'Only download content you have permission to save. No account needed.',
  yourPreview: 'YOUR PREVIEW',
  quality: 'QUALITY',
  mp3Note: 'Extracted as MP3 at the best available quality.',
  downloading: 'Downloading',
  downloadMp4: 'Download MP4',
  downloadMp3: 'Download MP3',
  downloadReady: 'Download ready — check your files.',
  savePhotos: 'Save to Photos',
  shareSheetSaveNote:
    'Opens the share sheet — tap Save Video to add it to Photos.',
  shortcutSetup: 'SHORTCUT SETUP',
  addToShareSheet: 'Add ReelGrab to your Share Sheet',
  shortcutIntro:
    'Download a shortcut once, then use it whenever you share a video.',
  shortcutStep1: 'Download a video or audio shortcut',
  shortcutStep2: 'Open the file and tap Add Shortcut',
  shortcutStep3: 'Choose ReelGrab from the share sheet',
  videoShortcut: 'Video shortcut',
  audioShortcut: 'Audio shortcut',
  safariInstructions:
    'On iPhone, open the public app page in Safari to install the shortcut.',
  privatePreviewNotice:
    'Shortcuts cannot reach this private preview. Publish ReelGrab, then install a fresh shortcut from the public app URL.',
  photosPermissionNote:
    'On first run, allow Shortcuts to add videos to Photos when iOS asks.',
  footerPersonal: 'For personal use only. Respect creators and platform rules.',
  footerNoAds: 'NO ACCOUNT · NO ADS',
  resolveFailed: 'Could not fetch that link',
  downloadFailed: 'Download failed',
  serverUnavailable:
    'The server was briefly unavailable ({status}) — try again in a moment.',
  unsupportedStreaming: 'This browser does not support streaming downloads.',
  emptyDownload: 'The download came back empty — try again shortly.',
  errorInvalidLink: 'That does not look like a valid link.',
  errorHttpOnly: 'Only http(s) links are supported.',
  errorUnsafeLink: 'That link points somewhere this app cannot fetch from.',
  errorMissingLink: 'Paste a video link first.',
  errorInvalidFormat: 'Invalid format id.',
  errorMediaInfo: 'Could not read the media details for that link.',
  errorTooManyRequests: 'One download every 10 seconds. Try again in {seconds}s.',
  errorDetailsPrefix: 'Download service details: ',
  appearance: 'Appearance',
  appearanceAuto: 'Auto',
  appearanceLight: 'Light',
  appearanceDark: 'Dark',
  switchToSorani: 'Switch to Kurdish Sorani',
  switchToEnglish: 'Switch to English',
  languageButton: 'کوردی',
  pageTitle: 'ReelGrab — Video & Audio Downloader',
};

type MessageKey = keyof typeof english;

const sorani: Record<MessageKey, string> = {
  brandTagline: 'ڤیدیۆ · دەنگ · هی تۆ',
  freeToUse: 'بەخۆڕایی',
  headlineFirst: 'کلیپەکانت هەڵبگرە.',
  headlineSecond: 'بە ئاسانی بیپارێزە.',
  introduction:
    'بە لینکی ڤیدیۆیەکی گشتی، فایلێک دروست بکە کە بتوانیت هەڵیبگریت. ڤیدیۆکە پاشەکەوت بکە، یان تەنها دەنگەکەی.',
  videoLink: 'لینکی ڤیدیۆ',
  urlPlaceholder: 'لینکی TikTok، Reel یان Short دابنێ',
  paste: 'دابنێ',
  detectedSource: 'سەرچاوە ناسراوە',
  worksWith: 'کار دەکات لەگەڵ',
  fetchingPreview: 'پێشبینین ئامادە دەکرێت',
  getPreview: 'پێشبینینی ڤیدیۆ ببینە',
  permissionNotice:
    'تەنها ئەو ناوەڕۆکە دابەزێنە کە مۆڵەتی پاشەکەوتکردنی هەتە. پێویستت بە هەژمار نییە.',
  yourPreview: 'پێشبینینی تۆ',
  quality: 'کوالێتی',
  mp3Note: 'دەنگ بە MP3 و بە باشترین کوالێتیی بەردەست دەرهێنراوە.',
  downloading: 'دادەبەزێت',
  downloadMp4: 'MP4 دابەزێنە',
  downloadMp3: 'MP3 دابەزێنە',
  downloadReady: 'ئامادەیە — فایلەکانت بپشکنە.',
  savePhotos: 'لە Photos پاشەکەوتی بکە',
  shareSheetSaveNote:
    'پەڕەی هاوبەشکردن دەکرێتەوە — Save Video بکە بۆ پاشەکەوتکردنی لە Photos.',
  shortcutSetup: 'دامەزراندنی Shortcut',
  addToShareSheet: 'ReelGrab بخەرە ناو پەڕەی هاوبەشکردن',
  shortcutIntro:
    'Shortcutەکە یەک جار دابەزێنە، پاشان هەرکاتێک ڤیدیۆیەک هاوبەش دەکەیت بەکاریبهێنە.',
  shortcutStep1: 'Shortcutی ڤیدیۆ یان دەنگ دابەزێنە',
  shortcutStep2: 'فایلەکە بکەرەوە و Add Shortcut هەڵبژێرە',
  shortcutStep3: 'لە پەڕەی هاوبەشکردن ReelGrab هەڵبژێرە',
  videoShortcut: 'Shortcutی ڤیدیۆ',
  audioShortcut: 'Shortcutی دەنگ',
  safariInstructions:
    'لە iPhone، پەڕەی گشتیی ئەپەکە لە Safari بکەرەوە بۆ دامەزراندنی Shortcut.',
  privatePreviewNotice:
    'Shortcut ناتوانێت بگاتە ئەم پێشبینینی تایبەتە. ReelGrab بڵاوبکەرەوە، پاشان Shortcutێکی نوێ لە لینکی گشتیی ئەپەکە دابەزێنە.',
  photosPermissionNote:
    'لە یەکەم بەکارهێناندا، کاتێک iOS داوای دەکات ڕێگە بدە Shortcut ڤیدیۆ لە Photos پاشەکەوت بکات.',
  footerPersonal: 'تەنها بۆ بەکارهێنانی کەسییە. ڕێز لە دروستکەران و یاساکانی پلاتفۆرم بگرە.',
  footerNoAds: 'بێ هەژمار · بێ ڕیکلام',
  resolveFailed: 'نەتوانرا ئەم لینکە بهێنرێتەوە',
  downloadFailed: 'داگرتن سەرکەوتوو نەبوو',
  serverUnavailable:
    'سێرڤەر بۆ ماوەیەکی کورت بەردەست نەبوو ({status}) — تکایە دوای ماوەیەک هەوڵ بدەوە.',
  unsupportedStreaming: 'ئەم وێبگەڕە پشتگیری داگرتنی بەردەوام ناکات.',
  emptyDownload: 'فایلی داگیراو بەتاڵ بوو — تکایە دووبارە هەوڵ بدەوە.',
  errorInvalidLink: 'وا دیارە ئەم لینکە دروست نییە.',
  errorHttpOnly: 'تەنها لینکەکانی http و https پشتگیری دەکرێن.',
  errorUnsafeLink: 'ئەم لینکە بۆ شوێنێک دەچێت کە ئەم بەرنامەیە ناتوانێت بیگەڕێتەوە.',
  errorMissingLink: 'سەرەتا لینکی ڤیدیۆ دابنێ.',
  errorInvalidFormat: 'ناسنامەی فۆرمات دروست نییە.',
  errorMediaInfo: 'نەتوانرا زانیارییەکانی میدیای ئەم لینکە بخوێندرێتەوە.',
  errorTooManyRequests: 'هەر ١٠ چرکە جارێک دەتوانیت دابەزێنیت. دوای {seconds} چرکە هەوڵ بدەوە.',
  errorDetailsPrefix: 'وردەکاریی هەڵەی خزمەتگوزاریی داگرتن: ',
  appearance: 'ڕووکار',
  appearanceAuto: 'خۆکار',
  appearanceLight: 'ڕووناک',
  appearanceDark: 'تاریک',
  switchToSorani: 'گۆڕین بۆ کوردیی سۆرانی',
  switchToEnglish: 'گۆڕین بۆ ئینگلیزی',
  languageButton: 'EN',
  pageTitle: 'ReelGrab — داگرتنی ڤیدیۆ و دەنگ',
};

export const translations: Record<Language, Record<MessageKey, string>> = {
  en: english,
  ckb: sorani,
};
