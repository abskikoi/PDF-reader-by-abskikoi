import { useEffect, useState } from 'react';

/**
 * Detects whether the current device is a mobile phone or tablet
 * so camera-based document scanning is shown only on mobile/tablet devices.
 */
export function useIsMobileOrTablet(): boolean {
  const detect = () => {
    if (typeof window === 'undefined') return false;
    const ua = window.navigator.userAgent || '';
    const isMobileUA =
      /android|iphone|ipad|ipod|tablet|playbook|silk|mobile/i.test(ua);
    // iPadOS reports as Macintosh with touch points
    const isIPadOS =
      /macintosh/i.test(ua) && (window.navigator.maxTouchPoints || 0) > 1;
    const isCoarsePointer = window.matchMedia
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
    return isMobileUA || isIPadOS || (isCoarsePointer && window.innerWidth <= 1280);
  };

  const [isMobileOrTablet, setIsMobileOrTablet] = useState<boolean>(detect);

  useEffect(() => {
    const onResize = () => setIsMobileOrTablet(detect());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return isMobileOrTablet;
}
