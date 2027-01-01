import type { ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { RaceRanking, reportArticles } from './RaceRanking';
import styles from './style.module.css';

const components = {
  img: () => null,
  table: ({ children }: { children?: ReactNode }) => (
    <div
      className={styles.tableScroll}
      tabIndex={0}
      role="region"
      aria-label="回答表格"
    >
      <table>{children}</table>
    </div>
  ),
};
const remarkPlugins = [remarkGfm];

export default function ChatAnswer({ content }: { content: string }) {
  const report = content.includes('公开报道，完整官方榜单待核实');
  const official = content.includes('官方领奖台');
  const articles = reportArticles(content);
  return (
    <Markdown
      skipHtml
      components={
        report || official
          ? {
              ...components,
              li: ({ node, children }) => (
                <RaceRanking
                  node={node}
                  articles={articles}
                  official={official}
                >
                  {children}
                </RaceRanking>
              ),
            }
          : components
      }
      remarkPlugins={remarkPlugins}
    >
      {content}
    </Markdown>
  );
}
