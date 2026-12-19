import { assistantGuide } from '@core/assistantGuide';
import { RouteMetadata } from '@core/components/RouteMetadata';
import { RegionExplorer } from '@core/components/RegionExplorer';
import {
  defaultGeographySource,
  matchesActivityRegion,
} from '@core/activityGeography';
import type { GeographySource, RegionSelection } from '@core/types';
import { runningJourneyPath } from '@core/runningJourney';
import { BrowserRouter, useMatch, useNavigate } from 'react-router-dom';
import './index.css';
import { lazy, useMemo, useState } from 'react';
import type { Activity } from '@/types';
import {
  useFilteredActivities,
  getAvailableYears,
  getActivityData,
} from '@/hooks/useActivities';
import { useTheme } from '@/hooks/useTheme';
import { Header } from '@/components/Header';
import { StatsCards } from '@/components/StatsCards';
import { ContributionHeatmap } from '@/components/ContributionHeatmap';
import { ActivityLog } from '@/components/ActivityLog';
import { RouteMap } from '@/components/RouteMap';
import { CalendarWidget } from '@/components/CalendarWidget';
import { ProfileCard } from '@/components/ProfileCard';
import { PersonalBest } from '@/components/PersonalBest';
import { TracksPage } from '@/components/TracksPage';
import { ChinaMap } from '@/components/ChinaMap';
import ActivityDetailPage from '@/components/ActivityDetailPage';

type Page = 'home' | 'tracks';
const AssistantGuide = lazy(() => import('@/components/AssistantGuide'));
const RunningJourneyPage = lazy(() => import('@/components/RunningJourney'));

function Dashboard() {
  const journey = useMatch(runningJourneyPath);
  const guide = useMatch('/' + assistantGuide.path);
  const navigate = useNavigate();
  const activities = getActivityData() as Activity[];
  const { dark, toggle } = useTheme();
  const [filter] = useState('all' as const);
  const [year, setYear] = useState<number | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<Activity | null>(
    null
  );
  const [regionSource, setRegionSource] = useState<GeographySource>(() =>
    defaultGeographySource(activities)
  );
  const [regionSelection, setRegionSelection] =
    useState<RegionSelection | null>(null);
  const [page, setPage] = useState<Page>('home');

  const years = getAvailableYears(activities);
  const filtered = useFilteredActivities(activities, filter, year);
  const heatmapYear = year ?? years[0] ?? new Date().getFullYear();

  const provinceFiltered = useMemo(
    () =>
      regionSelection?.regionId
        ? filtered.filter((a) => matchesActivityRegion(a, regionSelection))
        : filtered,
    [filtered, regionSelection]
  );

  if (/\/activity\/\d+\/?$/.test(window.location.pathname)) {
    return <ActivityDetailPage />;
  }

  return (
    <div className="min-h-screen bg-[var(--color-bg)]" data-filter={filter}>
      <Header
        dark={dark}
        toggleTheme={toggle}
        activities={activities}
        page={guide ? 'assistant' : journey ? 'journey' : page}
        onNavigate={(nextPage) => {
          setPage(nextPage);
          if (journey || guide) void navigate('/');
        }}
      />

      {guide ? (
        <AssistantGuide />
      ) : journey ? (
        <RunningJourneyPage />
      ) : page === 'tracks' ? (
        <TracksPage
          activities={filtered}
          filter={filter}
          onSelectActivity={setSelectedActivity}
          onBack={() => setPage('home')}
        />
      ) : (
        <main className="mx-auto max-w-[1400px] px-6 py-6">
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_380px]">
            {/* Left column */}
            <div className="min-w-0 space-y-6 overflow-hidden">
              <StatsCards
                activities={filtered}
                allActivities={activities}
                year={year}
                filter={filter}
                onSelectActivity={setSelectedActivity}
              />
              <ContributionHeatmap
                activities={filtered}
                year={heatmapYear}
                filter={filter}
                onSelectActivity={setSelectedActivity}
              />
              <ActivityLog
                activities={provinceFiltered}
                years={years}
                year={year}
                setYear={setYear}
                selectedActivity={selectedActivity}
                onSelectActivity={setSelectedActivity}
                filter={filter}
              />
            </div>

            {/* Right column */}
            <div className="flex min-w-0 flex-col gap-6 overflow-hidden">
              <ProfileCard
                activities={filtered}
                filter={filter}
                source={regionSource}
              />
              <RegionExplorer
                activities={filtered}
                source={regionSource}
                onSourceChange={setRegionSource}
                selection={regionSelection}
                onSelect={(selection) => {
                  setRegionSelection(selection);
                  setSelectedActivity(null);
                }}
              />
              <ChinaMap
                activities={filtered}
                filter={filter}
                source={regionSource}
                selectedProvince={
                  regionSelection?.level === 'province'
                    ? regionSelection.regionId
                    : null
                }
                onSelectProvince={(p) => {
                  setRegionSelection(
                    p
                      ? { source: regionSource, level: 'province', regionId: p }
                      : null
                  );
                  setSelectedActivity(null);
                }}
              />
              <RouteMap
                activities={provinceFiltered}
                selectedActivity={selectedActivity}
                dark={dark}
                onClearSelection={() => setSelectedActivity(null)}
              />
              <PersonalBest
                activities={activities}
                onSelectActivity={setSelectedActivity}
              />
              <CalendarWidget
                activities={filtered}
                onSelectActivity={setSelectedActivity}
              />
            </div>
          </div>
        </main>
      )}

      <footer className="border-t border-[var(--color-border)] py-6 text-center text-sm text-[var(--color-muted)]">
        &copy; {new Date().getFullYear()} Running Page 3.0
      </footer>
    </div>
  );
}

export default function DashboardTheme() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <RouteMetadata />
      <Dashboard />
    </BrowserRouter>
  );
}
