import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Brain,
  CandlestickChart,
  Check,
  ChevronDown,
  Code2,
  Compass,
  FolderKanban,
  Globe,
  Layers,
  Moon,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { JARVIS_MODES, JARVIS_MODE_MAP, getTierLabel } from '../../lib/aiWorkspace';
import { generateId } from '../../lib/calculations';
import type {
  AIConversation,
  AIMemoryCategory,
  AIMemoryItem,
  AIModeId,
  AIModelTier,
  AIProject,
  AIProjectStatus,
  AIResponseStyle,
  AISettings,
  AIUsageStats,
} from '../../types/journal';

function ModeIcon({ id, className }: { id: AIModeId; className?: string }) {
  switch (id) {
    case 'strategic':
      return <Compass className={className} />;
    case 'research':
      return <Globe className={className} />;
    case 'coding':
      return <Code2 className={className} />;
    case 'study':
      return <BookOpen className={className} />;
    case 'msl':
      return <CandlestickChart className={className} />;
    default:
      return <Layers className={className} />;
  }
}

/* ============================================================================
   EXPLORE VIEW (6 Specialized Modes + Prompt Starters)
   ============================================================================ */
export const JarvisExploreView: React.FC<{
  activeMode: AIModeId;
  onActivateMode: (mode: AIModeId) => void;
  onLaunchStarter: (mode: AIModeId, prompt: string) => void;
}> = ({ activeMode, onActivateMode, onLaunchStarter }) => {
  const [expandedMode, setExpandedMode] = useState<AIModeId | null>(activeMode);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <motion.header
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="space-y-1.5"
      >
        <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--j-text)]">
          Intelligence Modes
        </h2>
        <p className="text-sm text-[var(--j-text-secondary)] max-w-2xl leading-relaxed">
          Select a specialized reasoning profile to shape how N.O.X analyzes evidence, verifies sources, and formats output.
        </p>
      </motion.header>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {JARVIS_MODES.map((mode, idx) => {
          const isActive = activeMode === mode.id;
          const isExpanded = expandedMode === mode.id;
          return (
            <motion.div
              key={mode.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: idx * 0.04, ease: [0.22, 1, 0.36, 1] }}
              className={`flex flex-col rounded-2xl border p-4 sm:p-5 transition ${
                isActive
                  ? 'bg-[var(--j-surface)] border-[var(--j-accent-border)]'
                  : 'bg-[var(--j-bg-secondary)] border-[var(--j-border)] hover:border-[var(--j-border-strong)]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="h-9 w-9 rounded-xl bg-[var(--j-accent-soft)] text-[var(--j-accent)] flex items-center justify-center shrink-0">
                  <ModeIcon id={mode.id} className="w-4 h-4" />
                </div>
                <button
                  type="button"
                  onClick={() => onActivateMode(mode.id)}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition ${
                    isActive
                      ? 'bg-[var(--j-accent)] text-[var(--j-accent-fg)]'
                      : 'bg-[var(--j-surface)] text-[var(--j-text-secondary)] hover:text-[var(--j-text)]'
                  }`}
                >
                  {isActive ? 'Active' : 'Use mode'}
                </button>
              </div>

              <div className="mt-3 space-y-1">
                <h3 className="font-display text-sm font-bold text-[var(--j-text)]">
                  {mode.name}
                </h3>
                <p className="text-xs text-[var(--j-text-secondary)] leading-relaxed">
                  {mode.description}
                </p>
              </div>

              <div className="mt-4 pt-2 border-t border-[var(--j-border)]">
                <button
                  type="button"
                  onClick={() => setExpandedMode((cur) => (cur === mode.id ? null : mode.id))}
                  aria-expanded={isExpanded}
                  className="w-full min-h-[32px] flex items-center justify-between gap-2 text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--j-text-muted)] hover:text-[var(--j-text)] transition"
                >
                  <span>Prompt ideas · {mode.starters.length}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      isExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      key="mode-starters"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="pt-1.5 space-y-1">
                        {mode.starters.map((s) => (
                          <button
                            key={s.title}
                            type="button"
                            onClick={() => onLaunchStarter(mode.id, s.prompt)}
                            className="w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--j-text-secondary)] hover:text-[var(--j-text)] hover:bg-[var(--j-elevated)]/60 transition"
                          >
                            <span className="truncate">{s.title}</span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
   PROJECTS VIEW (Organize Conversations + Persistent Project Context)
   ============================================================================ */
export const JarvisProjectsView: React.FC<{
  projects: AIProject[];
  activeProjectId: string | null;
  conversations: AIConversation[];
  onCreateProject: (project: AIProject) => void;
  onUpdateProject: (project: AIProject) => void;
  onDeleteProject: (id: string) => void;
  onOpenProjectChats: (id: string) => void;
  onStartChatInProject: (id: string) => void;
}> = ({
  projects,
  activeProjectId,
  conversations,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onOpenProjectChats,
  onStartChatInProject,
}) => {
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AIProject | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [context, setContext] = useState('');
  const [status, setStatus] = useState<AIProjectStatus>('active');

  const openCreate = () => {
    setEditing(null);
    setName('');
    setDescription('');
    setContext('');
    setStatus('active');
    setFormOpen(true);
  };

  const openEdit = (p: AIProject) => {
    setEditing(p);
    setName(p.name);
    setDescription(p.description);
    setContext(p.context);
    setStatus(p.status);
    setFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    const now = new Date().toISOString();
    if (editing) {
      onUpdateProject({
        ...editing,
        name: cleanName.slice(0, 80),
        description: description.trim().slice(0, 280),
        context: context.trim().slice(0, 2000),
        status,
        updatedAt: now,
      });
    } else {
      onCreateProject({
        id: generateId(),
        name: cleanName.slice(0, 80),
        description: description.trim().slice(0, 280),
        context: context.trim().slice(0, 2000),
        status,
        createdAt: now,
        updatedAt: now,
      });
    }
    setFormOpen(false);
    setEditing(null);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--j-text)]">
            Projects
          </h2>
          <p className="text-sm text-[var(--j-text-secondary)]">
            Group conversations under persistent context, constraints, and goals.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[var(--j-accent)] px-4 text-xs font-semibold text-[var(--j-accent-fg)] transition"
        >
          <Plus className="w-4 h-4" />
          <span>New project</span>
        </button>
      </header>

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-[var(--j-border-strong)] bg-[var(--j-surface)] p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[var(--j-text)]">
              {editing ? 'Edit project' : 'Create project'}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="h-8 w-8 flex items-center justify-center rounded-lg text-[var(--j-text-muted)] hover:text-[var(--j-text)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Project name (e.g. Q1 Funded Eval)"
              className="sm:col-span-2 rounded-xl bg-[var(--j-bg)] border border-[var(--j-border)] px-3 py-2.5 text-sm text-[var(--j-text)] placeholder:text-[var(--j-text-muted)] focus:outline-none focus:border-[var(--j-accent)]"
            />
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as AIProjectStatus)}
              aria-label="Project status"
              className="rounded-xl bg-[var(--j-bg)] border border-[var(--j-border)] px-3 py-2.5 text-sm text-[var(--j-text)] focus:outline-none focus:border-[var(--j-accent)]"
            >
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="completed">Completed</option>
            </select>
          </div>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short summary (optional)"
            className="w-full rounded-xl bg-[var(--j-bg)] border border-[var(--j-border)] px-3 py-2.5 text-sm text-[var(--j-text)] placeholder:text-[var(--j-text-muted)] focus:outline-none focus:border-[var(--j-accent)]"
          />
          <textarea
            rows={4}
            value={context}
            onChange={(e) => setContext(e.target.value)}
            placeholder="Persistent context & instructions injected into every chat inside this project…"
            className="w-full rounded-xl bg-[var(--j-bg)] border border-[var(--j-border)] px-3 py-2.5 text-sm text-[var(--j-text)] placeholder:text-[var(--j-text-muted)] focus:outline-none focus:border-[var(--j-accent)] resize-y"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="min-h-[38px] rounded-xl px-3.5 text-xs font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[38px] rounded-xl bg-[var(--j-accent)] px-4 text-xs font-semibold text-[var(--j-accent-fg)]"
            >
              {editing ? 'Save changes' : 'Create project'}
            </button>
          </div>
        </form>
      )}

      {projects.length === 0 ? (
        <div className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-8 text-center space-y-2">
          <FolderKanban className="w-6 h-6 mx-auto text-[var(--j-text-muted)]" />
          <p className="text-sm font-medium text-[var(--j-text)]">No projects yet</p>
          <p className="text-xs text-[var(--j-text-muted)] max-w-sm mx-auto">
            Create a project to keep specific rules, objectives, or research context attached to related conversations.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {projects.map((p) => {
            const count = conversations.filter((c) => c.projectId === p.id).length;
            const isSelected = activeProjectId === p.id;
            return (
              <div
                key={p.id}
                className={`rounded-2xl border p-4 sm:p-5 flex flex-col gap-3 transition ${
                  isSelected
                    ? 'bg-[var(--j-surface)] border-[var(--j-accent-border)]'
                    : 'bg-[var(--j-bg-secondary)] border-[var(--j-border)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-bold text-[var(--j-text)] truncate">
                      {p.name}
                    </h3>
                    <p className="text-[11px] text-[var(--j-text-muted)] capitalize">
                      {p.status} · {count} {count === 1 ? 'chat' : 'chats'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      aria-label="Edit project"
                      className="h-8 w-8 flex items-center justify-center rounded-lg text-[var(--j-text-muted)] hover:text-[var(--j-text)] hover:bg-[var(--j-elevated)]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteProject(p.id)}
                      aria-label="Delete project"
                      className="h-8 w-8 flex items-center justify-center rounded-lg text-[var(--j-text-muted)] hover:text-[var(--j-error)] hover:bg-[var(--j-elevated)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {p.description && (
                  <p className="text-xs text-[var(--j-text-secondary)] line-clamp-2">
                    {p.description}
                  </p>
                )}
                {p.context && (
                  <p className="rounded-lg bg-[var(--j-bg)] px-3 py-2 text-[11px] text-[var(--j-text-muted)] line-clamp-2">
                    {p.context}
                  </p>
                )}
                <div className="mt-auto pt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onStartChatInProject(p.id)}
                    className="min-h-[36px] flex-1 rounded-xl bg-[var(--j-elevated)] text-xs font-semibold text-[var(--j-text)] hover:bg-[var(--j-accent)] hover:text-[var(--j-accent-fg)] transition"
                  >
                    New chat
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenProjectChats(p.id)}
                    className="min-h-[36px] rounded-xl border border-[var(--j-border)] px-3 text-xs font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)] transition"
                  >
                    Filter chats
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
   MEMORY VIEW (Inspect, Add, Edit, Delete, Enable/Disable Persistent Memories)
   ============================================================================ */
export const JarvisMemoryView: React.FC<{
  memories: AIMemoryItem[];
  memoryEnabled: boolean;
  onToggleMemoryEnabled: (enabled: boolean) => void;
  onAddMemory?: (content: string, category: AIMemoryCategory) => Promise<void> | void;
  onEditMemory?: (id: string, content: string, category: AIMemoryCategory) => Promise<void> | void;
  onDeleteMemory?: (id: string) => Promise<void> | void;
}> = ({
  memories,
  memoryEnabled,
  onToggleMemoryEnabled,
  onAddMemory,
  onEditMemory,
  onDeleteMemory,
}) => {
  const [query, setQuery] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<AIMemoryCategory>('preference');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<AIMemoryCategory>('preference');

  const filtered = memories.filter((m) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return m.content.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
  });

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newContent.trim();
    if (!clean || !onAddMemory) return;
    void onAddMemory(clean, newCategory);
    setNewContent('');
  };

  const startEdit = (item: AIMemoryItem) => {
    setEditingId(item.id);
    setEditContent(item.content);
    setEditCategory(item.category);
  };

  const commitEdit = () => {
    if (!editingId || !editContent.trim() || !onEditMemory) return;
    void onEditMemory(editingId, editContent.trim(), editCategory);
    setEditingId(null);
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--j-text)]">
            Memory
          </h2>
          <p className="text-sm text-[var(--j-text-secondary)]">
            Durable preferences, rules, and goals carried across conversations.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onToggleMemoryEnabled(!memoryEnabled)}
          className={`min-h-[38px] rounded-xl px-3.5 text-xs font-semibold border transition ${
            memoryEnabled
              ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-accent)]'
              : 'bg-[var(--j-surface)] border-[var(--j-border)] text-[var(--j-text-secondary)]'
          }`}
        >
          Memory: {memoryEnabled ? 'On' : 'Paused'}
        </button>
      </header>

      {onAddMemory && (
        <form
          onSubmit={handleAdd}
          className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-3.5 sm:p-4 flex flex-col sm:flex-row gap-2.5"
        >
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as AIMemoryCategory)}
            aria-label="Memory category"
            className="rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] px-3 py-2 text-xs text-[var(--j-text)] focus:outline-none focus:border-[var(--j-accent)]"
          >
            <option value="preference">Preference</option>
            <option value="rule">Rule</option>
            <option value="goal">Goal</option>
            <option value="context">Context</option>
          </select>
          <input
            type="text"
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="Add a rule, preference, or goal for N.O.X…"
            className="flex-1 rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] px-3 py-2 text-sm text-[var(--j-text)] placeholder:text-[var(--j-text-muted)] focus:outline-none focus:border-[var(--j-accent)]"
          />
          <button
            type="submit"
            disabled={!newContent.trim()}
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--j-accent)] px-4 text-xs font-semibold text-[var(--j-accent-fg)] disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>
        </form>
      )}

      {memories.length >= 4 && (
        <div className="relative">
          <Search className="w-4 h-4 text-[var(--j-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter saved memories…"
            className="w-full rounded-xl bg-[var(--j-bg-secondary)] border border-[var(--j-border)] pl-9 pr-3 py-2 text-sm text-[var(--j-text)] placeholder:text-[var(--j-text-muted)] focus:outline-none focus:border-[var(--j-accent)]"
          />
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-8 text-center space-y-2">
          <Brain className="w-6 h-6 mx-auto text-[var(--j-text-muted)]" />
          <p className="text-sm font-medium text-[var(--j-text)]">No memories found</p>
          <p className="text-xs text-[var(--j-text-muted)]">
            Say &ldquo;Remember…&rdquo; in chat or add a memory manually above.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--j-border)] rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] overflow-hidden">
          {filtered.map((item) => {
            const isEditing = editingId === item.id;
            return (
              <div key={item.id} className="p-4 flex items-start justify-between gap-3">
                {isEditing ? (
                  <div className="flex-1 space-y-2">
                    <div className="flex gap-2">
                      <select
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value as AIMemoryCategory)}
                        className="rounded-lg bg-[var(--j-surface)] border border-[var(--j-border)] px-2.5 py-1.5 text-xs text-[var(--j-text)]"
                      >
                        <option value="preference">Preference</option>
                        <option value="rule">Rule</option>
                        <option value="goal">Goal</option>
                        <option value="context">Context</option>
                      </select>
                      <input
                        type="text"
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="flex-1 rounded-lg bg-[var(--j-surface)] border border-[var(--j-border)] px-3 py-1.5 text-sm text-[var(--j-text)]"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="text-xs text-[var(--j-text-muted)] hover:text-[var(--j-text)] px-2 py-1"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={commitEdit}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--j-accent)] px-3 py-1 text-xs font-semibold text-[var(--j-accent-fg)]"
                      >
                        <Check className="w-3 h-3" />
                        <span>Save</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0 flex-1 space-y-1">
                      <span className="text-[11px] font-semibold capitalize text-[var(--j-accent)]">
                        {item.category}
                      </span>
                      <p className="text-sm text-[var(--j-text)] leading-relaxed">{item.content}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {onEditMemory && (
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          aria-label="Edit memory"
                          className="h-8 w-8 flex items-center justify-center rounded-lg text-[var(--j-text-muted)] hover:text-[var(--j-text)] hover:bg-[var(--j-surface)]"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {onDeleteMemory && (
                        <button
                          type="button"
                          onClick={() => void onDeleteMemory(item.id)}
                          aria-label="Delete memory"
                          className="h-8 w-8 flex items-center justify-center rounded-lg text-[var(--j-text-muted)] hover:text-[var(--j-error)] hover:bg-[var(--j-surface)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* ============================================================================
   SETTINGS VIEW (Theme, Model Tier, Response Style, Memory, Usage Stats)
   NO API KEY INPUT UI — key is managed strictly server-side.
   ============================================================================ */
export const JarvisSettingsView: React.FC<{
  settings: AISettings;
  usage: AIUsageStats;
  onUpdateSettings: (next: Partial<AISettings>) => void;
  onResetUsage: () => void;
}> = ({ settings, usage, onUpdateSettings, onResetUsage }) => {
  const approxTokens = Math.round((usage.totalInputChars + usage.totalOutputChars) / 4);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      <header className="space-y-1">
        <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[var(--j-text)]">
          Assistant Settings
        </h2>
        <p className="text-sm text-[var(--j-text-secondary)]">
          Tune N.O.X appearance, reasoning depth, and response structure.
        </p>
      </header>

      <div className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] divide-y divide-[var(--j-border)]">
        {/* Theme */}
        <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[var(--j-text)]">Workspace appearance</p>
            <p className="text-xs text-[var(--j-text-muted)]">
              Switch between refined obsidian dark mode and crisp daylight theme.
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] p-1">
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: 'dark' })}
              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                settings.theme === 'dark'
                  ? 'bg-[var(--j-elevated)] text-[var(--j-text)]'
                  : 'text-[var(--j-text-muted)] hover:text-[var(--j-text)]'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>Dark</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: 'light' })}
              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                settings.theme === 'light'
                  ? 'bg-[var(--j-elevated)] text-[var(--j-text)]'
                  : 'text-[var(--j-text-muted)] hover:text-[var(--j-text)]'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>Light</span>
            </button>
          </div>
        </div>

        {/* Model Tier */}
        <div className="p-4 sm:p-5 space-y-3">
          <div>
            <p className="text-sm font-semibold text-[var(--j-text)]">Reasoning tier</p>
            <p className="text-xs text-[var(--j-text-muted)]">
              Choose speed vs analytical depth for new responses.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(['fast', 'balanced', 'deep'] as AIModelTier[]).map((tier) => {
              const active = settings.modelTier === tier;
              const desc =
                tier === 'fast'
                  ? 'Rapid answers'
                  : tier === 'deep'
                  ? 'Full scrutiny'
                  : 'Daily default';
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => onUpdateSettings({ modelTier: tier })}
                  className={`rounded-xl border p-3 text-left transition ${
                    active
                      ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-text)]'
                      : 'bg-[var(--j-surface)] border-[var(--j-border)] text-[var(--j-text-secondary)] hover:text-[var(--j-text)]'
                  }`}
                >
                  <p className="text-xs font-semibold">{getTierLabel(tier)}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--j-text-muted)]">{desc}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Response Style */}
        <div className="p-4 sm:p-5 space-y-3">
          <div>
            <p className="text-sm font-semibold text-[var(--j-text)]">Response style</p>
            <p className="text-xs text-[var(--j-text-muted)]">
              Controls default verbosity across standard prompts.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(['concise', 'balanced', 'detailed'] as AIResponseStyle[]).map((style) => {
              const active = settings.responseStyle === style;
              return (
                <button
                  key={style}
                  type="button"
                  onClick={() => onUpdateSettings({ responseStyle: style })}
                  className={`min-h-[40px] rounded-xl border text-xs font-semibold capitalize transition ${
                    active
                      ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-text)]'
                      : 'bg-[var(--j-surface)] border-[var(--j-border)] text-[var(--j-text-secondary)] hover:text-[var(--j-text)]'
                  }`}
                >
                  {style}
                </button>
              );
            })}
          </div>
        </div>

        {/* Default Mode */}
        <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[var(--j-text)]">Default mode for new chats</p>
            <p className="text-xs text-[var(--j-text-muted)]">
              Applied automatically when starting a fresh conversation.
            </p>
          </div>
          <select
            value={settings.defaultMode}
            onChange={(e) => onUpdateSettings({ defaultMode: e.target.value as AIModeId })}
            className="rounded-xl bg-[var(--j-surface)] border border-[var(--j-border)] px-3 py-2 text-xs font-medium text-[var(--j-text)] focus:outline-none focus:border-[var(--j-accent)]"
          >
            {JARVIS_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        {/* Toggles */}
        <div className="p-4 sm:p-5 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[var(--j-text)]">Cross-conversation memory</p>
            <p className="text-xs text-[var(--j-text-muted)]">
              Include saved memories when building context.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdateSettings({ memoryEnabled: !settings.memoryEnabled })}
            className={`min-h-[34px] rounded-xl px-3.5 text-xs font-semibold border transition ${
              settings.memoryEnabled
                ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-accent)]'
                : 'bg-[var(--j-surface)] border-[var(--j-border)] text-[var(--j-text-secondary)]'
            }`}
          >
            {settings.memoryEnabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <div className="p-4 sm:p-5 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[var(--j-text)]">Show message timestamps</p>
            <p className="text-xs text-[var(--j-text-muted)]">
              Display local time beside conversation entries.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdateSettings({ showTimestamps: !settings.showTimestamps })}
            className={`min-h-[34px] rounded-xl px-3.5 text-xs font-semibold border transition ${
              settings.showTimestamps
                ? 'bg-[var(--j-accent-soft)] border-[var(--j-accent-border)] text-[var(--j-accent)]'
                : 'bg-[var(--j-surface)] border-[var(--j-border)] text-[var(--j-text-secondary)]'
            }`}
          >
            {settings.showTimestamps ? 'Shown' : 'Hidden'}
          </button>
        </div>
      </div>

      {/* Usage Summary */}
      <div className="rounded-2xl border border-[var(--j-border)] bg-[var(--j-bg-secondary)] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-[var(--j-text)]">Local usage summary</h3>
            <p className="text-xs text-[var(--j-text-muted)]">
              Recorded requests on this device. API credentials are managed securely server-side.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetUsage}
            className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-[var(--j-border)] px-2.5 text-xs font-medium text-[var(--j-text-secondary)] hover:text-[var(--j-text)]"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3 pt-1">
          <div className="rounded-xl bg-[var(--j-surface)] p-3">
            <p className="text-[11px] text-[var(--j-text-muted)]">Requests</p>
            <p className="mt-1 font-display text-lg font-bold tabular-nums text-[var(--j-text)]">
              {usage.totalRequests}
            </p>
          </div>
          <div className="rounded-xl bg-[var(--j-surface)] p-3">
            <p className="text-[11px] text-[var(--j-text-muted)]">Est. tokens</p>
            <p className="mt-1 font-display text-lg font-bold tabular-nums text-[var(--j-text)]">
              {approxTokens.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl bg-[var(--j-surface)] p-3">
            <p className="text-[11px] text-[var(--j-text-muted)]">Active mode</p>
            <p className="mt-1 text-xs font-semibold text-[var(--j-accent)] truncate">
              {JARVIS_MODE_MAP[settings.defaultMode]?.shortName || 'General'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
