import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { loadManifest, loadPage as fetchPage, prefetchPage } from '../lib/data.ts';
import type {
  ArchiveManifest,
  ManifestPage,
  ManifestSection,
  PageData,
  PageNeighbour,
} from '../lib/types.ts';

interface ArchiveContextValue {
  manifest: ArchiveManifest | null;
  error: string | null;
  retry: () => void;
  getSection: (slug: string) => ManifestSection | null;
  getPageMeta: (slug: string) => ManifestPage | null;
  getNeighbours: (slug: string) => { prev: PageNeighbour | null; next: PageNeighbour | null };
  loadPage: (slug: string) => Promise<PageData>;
  prefetchPage: (slug: string | null | undefined) => void;
}

const ArchiveContext = createContext<ArchiveContextValue | null>(null);

export function ArchiveProvider({ children }: { children: ReactNode }) {
  const [manifest, setManifest] = useState<ArchiveManifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    loadManifest()
      .then((loaded) => {
        if (!cancelled) setManifest(loaded);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load the archive index.');
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const value = useMemo<ArchiveContextValue>(() => {
    const pagesBySlug = new Map<string, ManifestPage>();
    const indexBySlug = new Map<string, number>();
    manifest?.pages.forEach((page, index) => {
      pagesBySlug.set(page.slug, page);
      indexBySlug.set(page.slug, index);
    });

    const getNeighbours = (slug: string) => {
      const pages = manifest?.pages ?? [];
      const index = indexBySlug.get(slug);
      if (index === undefined) return { prev: null, next: null };
      const prev = pages[index - 1];
      const next = pages[index + 1];
      return {
        prev: prev ? { slug: prev.slug, title: prev.title } : null,
        next: next ? { slug: next.slug, title: next.title } : null,
      };
    };

    return {
      manifest,
      error,
      retry,
      getSection: (slug) => manifest?.sections.find((section) => section.slug === slug) ?? null,
      getPageMeta: (slug) => pagesBySlug.get(slug) ?? null,
      getNeighbours,
      loadPage: fetchPage,
      prefetchPage,
    };
  }, [manifest, error, retry]);

  return <ArchiveContext.Provider value={value}>{children}</ArchiveContext.Provider>;
}

export function useArchive(): ArchiveContextValue {
  const value = useContext(ArchiveContext);
  if (!value) throw new Error('useArchive must be used inside ArchiveProvider');
  return value;
}
