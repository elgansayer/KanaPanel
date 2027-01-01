import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { isBrowserComicFile, readBrowserComicFile } from '../native/browserComicFiles';
import { resolveMediaUrl } from '../native/devicePaths';

/** Browser imports live in IndexedDB. Load off-screen images only as they approach the viewport. */
export const ComicImage = forwardRef<HTMLImageElement, React.ImgHTMLAttributes<HTMLImageElement>>(({
  src, loading, ...props
}, ref) => {
  const node = useRef<HTMLImageElement>(null);
  useImperativeHandle(ref, () => node.current!, []);
  const [local, setLocal] = useState<{ path: string; url: string }>();
  const browserFile = Boolean(src && isBrowserComicFile(src));

  useEffect(() => {
    if (!browserFile || !src) return;
    let active = true;
    let url = '';
    const load = () => {
      void readBrowserComicFile(src).then((blob) => {
        if (!active) return;
        url = URL.createObjectURL(blob);
        setLocal({ path: src, url });
      }).catch(() => {
        if (active) setLocal({ path: src, url: 'data:,' });
      });
    };
    const image = node.current;
    let observer: IntersectionObserver | undefined;
    if (loading === 'lazy' && image && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer?.disconnect();
        load();
      }, { rootMargin: '450px' });
      observer.observe(image);
    } else load();
    return () => {
      active = false;
      observer?.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, loading, browserFile]);

  return <img {...props} ref={node} loading={loading} src={browserFile ? local?.path === src ? local?.url : undefined : src && resolveMediaUrl(src)} />;
});
