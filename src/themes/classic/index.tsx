import type { ActivityDetail } from '@core/activityDetail';
import { assistantGuide } from '@core/assistantGuide';
import { RouteMetadata } from '@core/components/RouteMetadata';
import './styles/index.css';
import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, useParams } from 'react-router-dom';
import Index from './pages/index';
import { StatusPanel } from '@core/components/StatusPanel';
import { runningJourneyPath } from '@core/runningJourney';
import Header from './components/Header';
import { runReviewEnabled } from './runReviewRoutes';

const RunReviewSlot = lazy(() => import('./components/RunReviewPanel'));
const Total = lazy(() => import('./pages/total'));
const AssistantGuide = lazy(() => import('@/components/AssistantGuide'));
const RunningJourneyPage = lazy(() => import('@/components/RunningJourney'));
const ActivityDetailPage = lazy(
  () => import('@/components/ActivityDetailPage')
);
const fontStylesheet =
  'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:ital,wght@0,100;0,200;0,300;0,400;0,500;0,600;0,700;1,100;1,200;1,300;1,400;1,500;1,600;1,700&family=IBM+Plex+Sans:ital,wght@0,100..700;1,100..700&display=swap';

function reviewForRun(runId: number, detail: ActivityDetail | null) {
  return (
    <Suspense fallback={null}>
      <RunReviewSlot runId={runId} detail={detail} />
    </Suspense>
  );
}

function ClassicActivityDetail() {
  const { runId } = useParams();
  return (
    <ActivityDetailPage
      key={runId}
      renderReview={runReviewEnabled ? reviewForRun : undefined}
    />
  );
}

export default function ClassicTheme() {
  return (
    <>
      {/* Use system fonts until this optional stylesheet has loaded. */}
      <link
        rel="stylesheet"
        href={fontStylesheet}
        media="print"
        onLoad={({ currentTarget }) => {
          currentTarget.media = 'all';
        }}
      />
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <RouteMetadata />
        <Suspense
          fallback={<StatusPanel kind="loading" title="正在加载运动记录…" />}
        >
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/summary" element={<Total />} />
            <Route
              path={runningJourneyPath}
              element={
                <>
                  <Header />
                  <RunningJourneyPage />
                </>
              }
            />
            <Route
              path="/activity/:runId"
              element={<ClassicActivityDetail />}
            />
            <Route
              path={'/' + assistantGuide.path}
              element={
                <>
                  <Header />
                  <AssistantGuide />
                </>
              }
            />
            <Route path="*" element={<Index />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </>
  );
}
