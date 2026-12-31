import { Link } from 'react-router';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';

export function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <>
      <div className="crumbs">
        <Link to="/">Contents</Link>
      </div>
      <h1>Page not found</h1>
      <p className="lede">That page is not part of this archive.</p>
      <p>
        <Link to="/">Browse contents</Link>
      </p>
    </>
  );
}
