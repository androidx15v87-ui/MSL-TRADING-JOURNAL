import React from 'react';
import {
  Brain,
  Compass,
  FolderKanban,
  MessageSquare,
  MessageSquarePlus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { NoxIcon } from '../NoxIcon';
import type { AIConversation, AIProject, AISectionId } from '../../types/journal';

interface JarvisSidebarProps {
  section: AISectionId;
  onSelectSection: (section: AISectionId) => void;
  conversations: AIConversation[];
  activeConversationId?: string;
  projects: AIProject[];
  activeProjectId: string | null;
  onSelectProjectFilter: (projectId: string | null) => void;
  threadSearch: string;
  onThreadSearchChange: (q: string) => void;
  onSelectConversation: (convId: string) => void;
  onDeleteConversation: (convId: string) => void;
  onNewChat: () => void;
  isStreaming: boolean;
  memoriesCount: number;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const NAV_ITEMS: Array<{ id: AISectionId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const SidebarBody: React.FC<JarvisSidebarProps & { isMobile?: boolean }> = ({
  section,
  onSelectSection,
  conversations,
  activeConversationId,
  projects,
  activeProjectId,
  onSelectProjectFilter,
  threadSearch,
  onThreadSearchChange,
  onSelectConversation,
  onDeleteConversation,
  onNewChat,
  isStreaming,
  memoriesCount,
  onCloseMobile,
  isMobile,
}) => {
  const q = threadSearch.trim().toLowerCase();
  const filtered = conversations.filter((c) => {
    if (activeProjectId && c.projectId !== activeProjectId) return false;
    if (!q) return true;
    return (
      c.title.toLowerCase().includes(q) ||
      c.messages.some((m) => m.text.toLowerCase().includes(q))
    );
  });

  const activeProject = activeProjectId
    ? projects.find((p) => p.id === activeProjectId)
    : null;

  return (
    <div className="flex flex-col h-full bg-[var(--j-bg-secondary)]">
      <div className="px-3.5 pt-3.5 pb-3 border-b border-[var(--j-border)] flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 font-display text-xs font-bold tracking-[0.18em] uppercase text-[var(--j-text)]">
          <NoxIcon className="w-5 h-5" />
          <span>N.O.X</span>
        </span>
        {isMobile && onCloseMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="h-9 w-9 flex items-center justify-center rounded-lg text-[var(--j-text-secondary)] hover:text-[var(--j-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onSelectSection('chat');
            }}
            disabled={isStreaming}
            aria-label="New conversation"
            className="h-8 w-8 flex items-center justify-center rounded-lg text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:bg-[var(--j-surface)] disabled:opacity-45 transition"
          >
            <MessageSquarePlus className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Primary Workspace Navigation */}
      <nav aria-label="N.O.X sections" className="p-2.5 space-y-0.5 border-b border-[var(--j-border)]">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile?.();
              }}
              className={`w-full min-h-[40px] flex items-center justify-between gap-2.5 rounded-xl px-3 text-[13px] font-medium transition ${
                active
                  ? 'bg-[var(--j-surface)] text-[var(--j-text)]'
                  : 'text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:bg-[var(--j-surface)]/50'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon className={`w-4 h-4 ${active ? 'text-[var(--j-accent)]' : ''}`} />
                <span>{item.label}</span>
              </span>
              {item.id === 'memory' && memoriesCount > 0 && (
                <span className="text-[11px] tabular-nums text-[var(--j-text-muted)]">
                  {memoriesCount}
                </span>
              )}
              {item.id === 'projects' && projects.length > 0 && (
                <span className="text-[11px] tabular-nums text-[var(--j-text-muted)]">
                  {projects.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Conversations List */}
      <div className="flex-1 min-h-0 flex flex-col p-2.5">
        <div className="flex items-center justify-between px-1.5 pb-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--j-text-muted)]">
            {activeProject ? activeProject.name : 'Conversations'}
          </span>
          {activeProject && (
            <button
              type="button"
              onClick={() => onSelectProjectFilter(null)}
              className="text-[11px] text-[var(--j-accent)] hover:opacity-80"
            >
              All
            </button>
          )}
        </div>

        <div className="relative mb-2">
          <Search className="w-3.5 h-3.5 text-[var(--j-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={threadSearch}
            onChange={(e) => onThreadSearchChange(e.target.value)}
            placeholder="Search conversations…"
            aria-label="Search conversations"
            className="w-full rounded-lg bg-[var(--j-surface)] border border-[var(--j-border)] pl-8 pr-2.5 py-1.5 text-xs text-[var(--j-text)] placeholder:text-[var(--j-text-muted)] outline-none focus:outline-none focus-visible:outline-none focus:border-[var(--j-accent)]"
          />
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain space-y-0.5 pr-0.5">
          {filtered.map((conv) => {
            const active = conv.id === activeConversationId && section === 'chat';
            return (
              <div
                key={conv.id}
                className={`group flex items-center justify-between gap-1 rounded-lg px-2.5 py-2 transition ${
                  active
                    ? 'bg-[var(--j-elevated)] text-[var(--j-text)]'
                    : 'text-[var(--j-text-secondary)] hover:bg-[var(--j-surface)] hover:text-[var(--j-text)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (isStreaming) return;
                    onSelectConversation(conv.id);
                    onSelectSection('chat');
                    onCloseMobile?.();
                  }}
                  className="flex-1 min-w-0 text-left text-xs font-medium truncate"
                >
                  {conv.title}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteConversation(conv.id)}
                  aria-label="Delete conversation"
                  className="opacity-60 sm:opacity-0 sm:group-hover:opacity-100 h-7 w-7 flex items-center justify-center rounded-md text-[var(--j-text-muted)] hover:text-[var(--j-error)] transition shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-[var(--j-text-muted)]">
              No matching conversations.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export const JarvisSidebar: React.FC<JarvisSidebarProps> = (props) => {
  return (
    <>
      <aside className="hidden lg:flex w-64 xl:w-72 shrink-0 flex-col border-r border-[var(--j-border)] overflow-hidden">
        <SidebarBody {...props} />
      </aside>

      {props.mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex bg-black/60 backdrop-blur-sm"
          onClick={props.onCloseMobile}
        >
          <div
            className="w-[82vw] max-w-[300px] h-full border-r border-[var(--j-border-strong)] shadow-2xl pt-safe pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <SidebarBody {...props} isMobile />
          </div>
        </div>
      )}
    </>
  );
};
