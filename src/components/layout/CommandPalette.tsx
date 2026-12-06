import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  Bell,
  Calendar,
  FolderKanban,
  Kanban,
  LayoutDashboard,
  Moon,
  Search,
  Settings,
  Shield,
  Sun,
  Users,
} from 'lucide-react';
import { useNexus } from '../../context/NexusContext';
import type { AppView } from '../../types/nexus';

interface CommandAction {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

export function CommandPalette() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveView,
    projects,
    tasks,
    workspaces,
    setActiveWorkspaceId,
    setSelectedProjectId,
    setInspectedTaskId,
    effectiveTheme,
    setTheme,
    isAdmin,
  } = useNexus();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [commandPaletteOpen]);

  const actions = useMemo<CommandAction[]>(() => {
    const navs: Array<{ id: AppView; label: string; icon: React.ReactNode }> = [
      { id: 'dashboard', label: 'Go to Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
      { id: 'board', label: 'Go to Kanban Board', icon: <Kanban className="w-4 h-4" /> },
      { id: 'projects', label: 'Go to Projects', icon: <FolderKanban className="w-4 h-4" /> },
      { id: 'calendar', label: 'Go to Calendar & Timeline', icon: <Calendar className="w-4 h-4" /> },
      { id: 'analytics', label: 'Go to Analytics', icon: <BarChart3 className="w-4 h-4" /> },
      { id: 'workspace', label: 'Go to Team & Workspace', icon: <Users className="w-4 h-4" /> },
      { id: 'notifications', label: 'Go to Notifications', icon: <Bell className="w-4 h-4" /> },
      { id: 'settings', label: 'Go to User Settings', icon: <Settings className="w-4 h-4" /> },
    ];

    if (isAdmin) {
      navs.push({ id: 'admin', label: 'Go to Admin Console', icon: <Shield className="w-4 h-4" /> });
    }

    const list: CommandAction[] = navs.map((n) => ({
      id: `nav_${n.id}`,
      group: 'Navigation',
      label: n.label,
      icon: n.icon,
      onSelect: () => {
        setActiveView(n.id);
        setCommandPaletteOpen(false);
      },
    }));

    list.push({
      id: 'toggle_theme',
      group: 'Preferences',
      label: effectiveTheme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme',
      icon: effectiveTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />,
      onSelect: () => {
        void setTheme(effectiveTheme === 'dark' ? 'LIGHT' : 'DARK');
        setCommandPaletteOpen(false);
      },
    });

    workspaces.forEach((ws) => {
      list.push({
        id: `ws_${ws.workspaceId}`,
        group: 'Workspaces',
        label: `Switch workspace: ${ws.workspaceName}`,
        hint: ws.role,
        icon: <Users className="w-4 h-4" />,
        onSelect: () => {
          setActiveWorkspaceId(ws.workspaceId);
          setCommandPaletteOpen(false);
        },
      });
    });

    projects.forEach((p) => {
      list.push({
        id: `prj_${p.id}`,
        group: 'Projects',
        label: `${p.key} — ${p.name}`,
        hint: p.status,
        icon: <FolderKanban className="w-4 h-4" />,
        onSelect: () => {
          setSelectedProjectId(p.id);
          setActiveView('board');
          setCommandPaletteOpen(false);
        },
      });
    });

    tasks.slice(0, 40).forEach((t) => {
      list.push({
        id: `tsk_${t.id}`,
        group: 'Tasks',
        label: `${t.taskKey} ${t.title}`,
        hint: t.priority,
        icon: <Kanban className="w-4 h-4" />,
        onSelect: () => {
          setSelectedProjectId(t.projectId);
          setActiveView('board');
          setInspectedTaskId(t.id);
          setCommandPaletteOpen(false);
        },
      });
    });

    return list;
  }, [
    effectiveTheme,
    isAdmin,
    projects,
    setActiveView,
    setActiveWorkspaceId,
    setCommandPaletteOpen,
    setInspectedTaskId,
    setSelectedProjectId,
    setTheme,
    tasks,
    workspaces,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 14);
    return actions
      .filter((a) => a.label.toLowerCase().includes(q) || a.group.toLowerCase().includes(q))
      .slice(0, 16);
  }, [actions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].onSelect();
    } else if (e.key === 'Escape') {
      setCommandPaletteOpen(false);
    }
  };

  return (
    <AnimatePresence>
      {commandPaletteOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setCommandPaletteOpen(false)}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-xl rounded-xl border border-slate-200 dark:border-[#232838] bg-white dark:bg-[#11141C] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-[#232838]">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Search tasks, projects, workspaces, or commands..."
                className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
              />
              <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-slate-200 dark:border-[#232838] text-slate-400">
                ESC
              </kbd>
            </div>

            <div className="max-h-80 overflow-y-auto py-2">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  No matching commands or records.
                </div>
              ) : (
                filtered.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={item.onSelect}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                      idx === activeIndex
                        ? 'bg-indigo-600/10 text-indigo-600 dark:text-indigo-300'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#171B26]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-slate-400 shrink-0">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </div>
                    <span className="text-xs text-slate-400 shrink-0">{item.hint || item.group}</span>
                  </button>
                ))
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
