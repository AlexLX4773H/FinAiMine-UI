import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import styles from './Markdown.module.css';

const REMARK_PLUGINS = [remarkGfm];
const SAFE_URL = /^https?:\/\//i;
const WIKI_ENTRY_URL = /^\/wiki\?entry=[\w.%~+:-]+$/;

/** Allow absolute HTTP(S) addresses, and same-origin wiki entry links when allowed for the signed-in role. */
function makeUrlTransform(allowWikiLinks: boolean): (url: string) => string {
  return (url: string) => {
    if (SAFE_URL.test(url)) return url;
    if (allowWikiLinks && WIKI_ENTRY_URL.test(url)) return url;
    return '';
  };
}

const urlTransformWithWiki = makeUrlTransform(true);
const urlTransformWithoutWiki = makeUrlTransform(false);

const components: Components = {
  a({ href, children }) {
    // A link that was not safe has no address left: keep its words, drop the link.
    if (!href) return <span>{children}</span>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
  // The assistant does not load pictures from other sites: its alt text stands in.
  img({ alt }) {
    return alt ? <span>{alt}</span> : null;
  },
  table({ children }) {
    return (
      <div className={styles.scroll}>
        <table>{children}</table>
      </div>
    );
  },
  // The page owns the h1; an answer's headings sit under it.
  h1: ({ children }) => <h2>{children}</h2>,
  h2: ({ children }) => <h2>{children}</h2>,
  h3: ({ children }) => <h2>{children}</h2>,
  h4: ({ children }) => <h3>{children}</h3>,
  h5: ({ children }) => <h3>{children}</h3>,
  h6: ({ children }) => <h3>{children}</h3>,
};

/** Render GFM with safe links that open in a new tab. Wiki links render as plain text when `allowWikiLinks` is false. */
export const Markdown = memo(function Markdown({
  text,
  allowWikiLinks = true,
}: {
  text: string;
  allowWikiLinks?: boolean;
}) {
  return (
    <div className={styles.root}>
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        skipHtml
        urlTransform={allowWikiLinks ? urlTransformWithWiki : urlTransformWithoutWiki}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
