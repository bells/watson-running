import { use } from 'react';
import { Link } from 'react-router-dom';
import {
  assistantExamples,
  assistantFaq,
  assistantGuide,
  assistantProjects,
  reviewInfo,
} from '@core/assistantGuide';
import { THEME_PRESET } from '@core/config';
import { AssistantLauncherContext } from '../RunAgentAssistant';
import styles from './style.module.css';

export default function AssistantGuide() {
  const launch = use(AssistantLauncherContext);
  return (
    <main data-assistant-guide="" className={styles.guide} lang="zh-CN">
      <header className={styles.intro}>
        <div>
          <h1>{assistantGuide.heading}</h1>
          <p>{assistantGuide.description}</p>
        </div>
        {launch && (
          <button
            type="button"
            className={styles.open}
            aria-haspopup="dialog"
            onClick={() => launch()}
          >
            打开助手 <span aria-hidden="true">↗</span>
          </button>
        )}
      </header>
      <section>
        <h2>试试这样问</h2>
        <p>
          {launch
            ? '选择问题后可编辑，已有草稿会保留。'
            : '当前站点未开启在线问答，以下是提问示例。'}
        </p>
        <ol className={styles.examples}>
          {assistantExamples.map(({ label, question }, index) => {
            const content = (
              <>
                <span className={styles.label}>
                  <span aria-hidden="true">0{index + 1}</span>
                  {label}
                </span>
                <span>{question}</span>
              </>
            );
            return (
              <li key={label}>
                {launch ? (
                  <button
                    type="button"
                    className={styles.example}
                    aria-haspopup="dialog"
                    onClick={() => launch(question)}
                  >
                    {content}
                    <span aria-hidden="true" className={styles.arrow}>
                      ↗
                    </span>
                  </button>
                ) : (
                  <div className={styles.example}>{content}</div>
                )}
              </li>
            );
          })}
        </ol>
      </section>
      <section className={styles.review}>
        <h2>单次跑步复盘</h2>
        <p>{reviewInfo}</p>
        {THEME_PRESET === 'classic' && (
          <Link to="/">
            前往跑步记录 <span aria-hidden="true">↗</span>
          </Link>
        )}
      </section>
      <section className={styles.faq}>
        <h2>常见问题</h2>
        {assistantFaq.map(({ question, answer }) => (
          <details key={question}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
      </section>
      <footer>
        <h2>项目与数据来源</h2>
        {assistantProjects.map(({ name, url, description }) => (
          <p key={url}>
            <a href={url}>
              {name} <span aria-hidden="true">↗</span>
            </a>
            {description}
          </p>
        ))}
      </footer>
    </main>
  );
}
