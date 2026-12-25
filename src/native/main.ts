// Entry point of the store edition: bundled fonts, then the shared app.
// Fonts are imported one by one, not through a CSS file, so vite.config.ts can drop the .woff copies.
import '@fontsource/biz-udpgothic/400.css';
import '@fontsource/biz-udpgothic/700.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '../main';
