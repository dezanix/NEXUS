/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { MotionConfig } from 'motion/react';
import { NexusProvider, useNexus } from './context/NexusContext';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { ConfirmDialogHost, ToastViewport } from './components/ui/Primitives';
import { BrandedIntroLoader, PageTransitionView } from './components/motion/MotionSystem';
import { AuthView, OnboardingWizard } from './components/auth/AuthView';
import { AppShell } from './components/layout/AppShell';
import { CommandPalette } from './components/layout/CommandPalette';
import { ShortcutsModal } from './components/layout/ShortcutsModal';
import { DashboardView } from './components/dashboard/DashboardView';
import { KanbanView } from './components/kanban/KanbanView';
import { ProjectsView } from './components/projects/ProjectsView';
import { CalendarTimelineView } from './components/calendar/CalendarTimelineView';
import { AnalyticsView } from './components/analytics/AnalyticsView';
import { WorkspaceView } from './components/workspace/WorkspaceView';
import { NotificationsView } from './components/notifications/NotificationsView';
import { AdminView } from './components/admin/AdminView';
import { SettingsView } from './components/settings/SettingsView';

function NexusRouter() {
  const { authReady, user, isGuestMode, workspaces, workspacesLoaded, activeView, reducedMotion } =
    useNexus();

  const viewCategory =
    activeView === 'board'
      ? 'board'
      : activeView === 'analytics'
      ? 'analytics'
      : activeView === 'settings' || activeView === 'admin'
      ? 'settings'
      : 'workspace';

  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'user'}>
      <BrandedIntroLoader />

      {!authReady || (user && !workspacesLoaded) ? (
        <div className="min-h-screen flex items-center justify-center bg-[#090B10] text-slate-400 text-xs">
          Verifying workspace session...
        </div>
      ) : !user && !isGuestMode ? (
        <AuthView />
      ) : (user || isGuestMode) && workspaces.length === 0 ? (
        <OnboardingWizard />
      ) : (
        <AppShell>
          <PageTransitionView viewKey={activeView} category={viewCategory}>
            {activeView === 'dashboard' && <DashboardView />}
            {activeView === 'board' && <KanbanView />}
            {activeView === 'projects' && <ProjectsView />}
            {activeView === 'calendar' && <CalendarTimelineView />}
            {activeView === 'analytics' && <AnalyticsView />}
            {activeView === 'workspace' && <WorkspaceView />}
            {activeView === 'notifications' && <NotificationsView />}
            {activeView === 'admin' && <AdminView />}
            {activeView === 'settings' && <SettingsView />}
          </PageTransitionView>
        </AppShell>
      )}

      <CommandPalette />
      <ShortcutsModal />
      <ToastViewport />
      <ConfirmDialogHost />
    </MotionConfig>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <NexusProvider>
        <NexusRouter />
      </NexusProvider>
    </ErrorBoundary>
  );
}
