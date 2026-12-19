import type { PropsWithChildren } from 'react';
import Header from '../Header';

const Layout = ({ children }: PropsWithChildren) => {
  return (
    <>
      <Header />
      <div className="mx-auto mb-16 max-w-screen-2xl p-4 lg:px-16 lg:py-8">
        {children}
      </div>
    </>
  );
};

export default Layout;
