import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { THEME_PRESET } from '../config';
import { searchMetadata } from '../searchPages';

export function RouteMetadata() {
  const { pathname } = useLocation();
  useEffect(() => {
    const { title, meta, canonical, graph } = searchMetadata(
      pathname,
      import.meta.env.BASE_URL,
      THEME_PRESET === 'classic'
    );
    document.title = title;
    const head = document.head;
    head
      .querySelectorAll('[data-search]')
      .forEach((element) => element.remove());
    const append = (element: HTMLElement) => {
      element.dataset.search = '';
      head.append(element);
    };
    for (const [key, content] of Object.entries(meta)) {
      const element = document.createElement('meta');
      element.setAttribute(key.startsWith('og:') ? 'property' : 'name', key);
      element.content = content;
      append(element);
    }
    if (canonical && graph) {
      const link = document.createElement('link');
      link.rel = 'canonical';
      link.href = canonical;
      append(link);
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.textContent = JSON.stringify(graph);
      append(script);
    }
  }, [pathname]);
  return null;
}
