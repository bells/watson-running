import { siteOrigin } from '../core/searchPages';

interface ISiteMetadataResult {
  siteTitle: string;
  siteUrl: string;
  description: string;
  logo: string;
  navLinks: {
    name: string;
    url: string;
    internal?: boolean;
  }[];
}

const getBasePath = () => {
  const baseUrl = import.meta.env.BASE_URL;
  return baseUrl === '/' ? '' : baseUrl.replace(/\/+$/, '');
};

const data: ISiteMetadataResult = {
  siteTitle: 'Watson Running Page',
  siteUrl: siteOrigin + '/',
  logo: `${getBasePath()}/images/logo.png`,
  description: "Watson's personal running platform",
  navLinks: [
    {
      name: 'summary',
      url: '/summary',
      internal: true,
    },
    {
      name: 'blog',
      url: 'https://bells.github.io/',
    },
    {
      name: 'about',
      url: 'https://github.com/bells/watson-running',
    },
  ],
};

export default data;
