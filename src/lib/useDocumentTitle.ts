import { useEffect } from 'react';

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} — Book of Truth` : 'Book of Truth';
  }, [title]);
}
