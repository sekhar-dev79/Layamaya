import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { AUDIO_TOOL_CATEGORIES, AUDIO_TOOL_LIST, findAudioTool, searchAudioTools, type AudioToolCategory, type AudioToolDef } from '@/config/audioTools';
import { readRecent } from './recentTools';

function ToolLink({ tool }: { tool: AudioToolDef }) {
  return (
    <li>
      <Link to={`/tools?tool=${tool.id}`}>
        <tool.icon aria-hidden="true" />
        <span>
          <strong>{tool.title}</strong>
          <small>{tool.shortDesc}</small>
        </span>
      </Link>
    </li>
  );
}

export function ToolsIndex() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<AudioToolCategory>('All');
  const recent = useMemo(() => readRecent().map(findAudioTool).filter((t): t is AudioToolDef => Boolean(t)), []);
  const found = useMemo(() => searchAudioTools(query), [query]);
  const searching = query.trim().length > 0;
  const groups = AUDIO_TOOL_CATEGORIES.filter((c) => c !== 'All' && (category === 'All' || c === category));
  return (
    <div className="tools-index">
      <header>
        <h1>Audio tools</h1>
        <p>{AUDIO_TOOL_LIST.length} tools that work on your own device. Your files are never uploaded.</p>
        <div className="tools-search">
          <Search aria-hidden="true" />
          <input type="search" value={query} placeholder="Search, for example “remove noise”" aria-label="Search tools" onChange={(e) => setQuery(e.target.value)} />
          {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')}><X /></button>}
        </div>
      </header>
      {searching ? (
        <section aria-label="Search results">
          {found.length ? (
            <ul>{found.map((t) => <ToolLink key={t.id} tool={t} />)}</ul>
          ) : (
            <p className="tools-none">No tool matches “{query}”. Try another word, like “cut”, “voice” or “mp3”.</p>
          )}
        </section>
      ) : (
        <>
          <div className="tools-tabs" role="group" aria-label="Categories">
            {AUDIO_TOOL_CATEGORIES.map((c) => (
              <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>
            ))}
          </div>
          {category === 'All' && recent.length > 0 && (
            <section>
              <h2>Used recently</h2>
              <div className="tools-recent">
                {recent.map((t) => <Link key={t.id} to={`/tools?tool=${t.id}`}><t.icon aria-hidden="true" /> {t.title}</Link>)}
              </div>
            </section>
          )}
          {groups.map((c) => (
            <section key={c} aria-label={c}>
              <h2>{c}</h2>
              <ul>{AUDIO_TOOL_LIST.filter((t) => t.category === c).map((t) => <ToolLink key={t.id} tool={t} />)}</ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
