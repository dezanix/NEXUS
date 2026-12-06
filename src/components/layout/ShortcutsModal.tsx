import React from 'react';
import { Modal } from '../ui/Primitives';
import { useNexus } from '../../context/NexusContext';

const SHORTCUTS = [
  { keys: 'Ctrl / Cmd + K', desc: 'Open global command palette' },
  { keys: 'G then D', desc: 'Navigate to Dashboard' },
  { keys: 'G then B', desc: 'Navigate to Kanban Board' },
  { keys: 'G then P', desc: 'Navigate to Projects' },
  { keys: 'G then C', desc: 'Navigate to Calendar & Timeline' },
  { keys: 'G then A', desc: 'Navigate to Analytics' },
  { keys: '?', desc: 'Toggle keyboard shortcuts guide' },
  { keys: 'Esc', desc: 'Close active dialog or drawer' },
];

export function ShortcutsModal() {
  const { shortcutsModalOpen, setShortcutsModalOpen } = useNexus();

  return (
    <Modal
      open={shortcutsModalOpen}
      onClose={() => setShortcutsModalOpen(false)}
      title="Keyboard Shortcuts"
      description="Navigate NEXUS rapidly without leaving the keyboard."
    >
      <div className="divide-y divide-slate-200 dark:divide-[#232838]">
        {SHORTCUTS.map((s) => (
          <div key={s.keys} className="flex items-center justify-between py-2.5 text-sm">
            <span className="text-slate-700 dark:text-slate-300">{s.desc}</span>
            <kbd className="font-mono text-xs px-2 py-1 rounded border border-slate-200 dark:border-[#232838] bg-slate-50 dark:bg-[#090B10] text-slate-600 dark:text-slate-300">
              {s.keys}
            </kbd>
          </div>
        ))}
      </div>
    </Modal>
  );
}
