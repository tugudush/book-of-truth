/**
 * MOSS playback needs `fetch`, `Blob`, object URLs and an `Audio` element.
 */
export function isMossSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.fetch === 'function' &&
    typeof window.Blob === 'function' &&
    typeof window.Audio === 'function' &&
    typeof URL.createObjectURL === 'function' &&
    typeof URL.revokeObjectURL === 'function'
  );
}
