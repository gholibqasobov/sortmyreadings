import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

export interface VideoApi {
  /** Current playback time in seconds (last reported by the player). */
  time(): number;
  seek(seconds: number): void;
}

/**
 * YouTube player driven through its postMessage API (no YouTube script is loaded into the page):
 * we only listen for the current time and send "seek".
 */
export const VideoView = forwardRef<
  VideoApi,
  { videoId: string; start?: number; onTime?: (t: number) => void; dragging?: boolean }
>(function VideoView({ videoId, start, onTime, dragging }, ref) {
  const frame = useRef<HTMLIFrameElement>(null);
  const now = useRef(start ?? 0);
  const onTimeRef = useRef(onTime);
  onTimeRef.current = onTime;

  const post = (msg: object) =>
    frame.current?.contentWindow?.postMessage(
      JSON.stringify({ id: 1, channel: 'widget', ...msg }),
      '*',
    );

  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin)) return;
      let data: { event?: string; info?: { currentTime?: number } };
      try {
        data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      const t = data?.info?.currentTime;
      if (typeof t === 'number') {
        now.current = t;
        onTimeRef.current?.(t);
      }
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);

  useImperativeHandle(ref, () => ({
    time: () => now.current,
    seek(seconds) {
      post({ event: 'command', func: 'seekTo', args: [seconds, true] });
      post({ event: 'command', func: 'playVideo', args: [] });
      now.current = seconds;
    },
  }));

  const params = new URLSearchParams({
    enablejsapi: '1',
    origin: location.origin,
    rel: '0',
    modestbranding: '1',
    ...(start ? { start: String(Math.floor(start)) } : {}),
  });
  return (
    <div className="grid size-full place-items-center bg-black">
      <iframe
        ref={frame}
        src={`https://www.youtube-nocookie.com/embed/${videoId}?${params}`}
        title="Video"
        className="aspect-video max-h-full w-full border-0"
        style={dragging ? { pointerEvents: 'none' } : undefined}
        allow="fullscreen; picture-in-picture; encrypted-media; autoplay"
        referrerPolicy="strict-origin-when-cross-origin"
        onLoad={() => post({ event: 'listening' })}
      />
    </div>
  );
});
