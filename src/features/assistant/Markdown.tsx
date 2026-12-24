import { memo, useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import styles from './Markdown.module.css';

const REMARK_PLUGINS = [remarkGfm];
const SAFE_URL = /^https?:\/\//i;
const WIKI_ENTRY_URL = /^\/wiki\?entry=[\w.%~+:-]+$/;

/**
 * Allow absolute HTTP(S) addresses, and strict `/wiki?entry=...` links when `wikiOrigin` is non-null.
 * `wikiOrigin: ""` keeps relative same-origin links; a configured origin prefixes them (`https://data.example.com/wiki?entry=...`).
 */
function makeUrlTransform(wikiOrigin: string | null): (url: string) => string {
  return (url: string) => {
    if (SAFE_URL.test(url)) return url;
    if (wikiOrigin !== null && WIKI_ENTRY_URL.test(url)) return `${wikiOrigin}${url}`;
    return '';
  };
}

const urlTransformSameOriginWiki = makeUrlTransform('');
const urlTransformWithoutWiki = makeUrlTransform(null);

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

/** Render GFM with safe links that open in a new tab. Wiki links render as plain text when `wikiOrigin` is null. */
export const Markdown = memo(function Markdown({
  text,
  wikiOrigin = '',
}: {
  text: string;
  wikiOrigin?: string | null;
}) {
  const urlTransform = useMemo(() => {
    if (wikiOrigin === null) return urlTransformWithoutWiki;
    if (wikiOrigin === '') return urlTransformSameOriginWiki;
    return makeUrlTransform(wikiOrigin);
  }, [wikiOrigin]);

  return (
    <div className={styles.root}>
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        skipHtml
        urlTransform={urlTransform}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
