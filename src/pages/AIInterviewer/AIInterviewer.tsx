import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { Bot, CheckCircle2, ChevronRight, Clock, Copy, ExternalLink, Loader2, Search, Users, X, Link2, Video } from 'lucide-react';
import styles from './AIInterviewer.module.css';
import {
  buildInviteUrl,
  createInterviewInvite,
  fetchAiInterviewInvites,
  fetchInterviewCandidateOptions,
  fetchAiInterviewSets,
  ensureDefaultInterviewSet,
  type AiInterviewInviteRow,
  type InterviewCandidateOption,
} from '../../services/aiInterview';
import { getRecordingSignedUrl } from '../../services/interviewRecordings';
import { useStore } from '../../store/useStore';
import type { AiInterviewSet, AiInterviewQuestion } from '../../types/database';

type Tab = 'all' | 'completed' | 'started' | 'notStarted';

function initials(name: string) {
  return name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function statusClass(status: string) {
  if (status === 'Completed') return styles.statusCompleted;
  if (status === 'Started') return styles.statusStarted;
  if (status === 'Not Started') return styles.statusNotStarted;
  return '';
}

function candidateOptionKey(option: InterviewCandidateOption) {
  return `${option.evaluation.id}:${option.candidate.id}:${option.project.id}`;
}

function getInviteCandidateName(invite: AiInterviewInviteRow) {
  return invite.candidate?.full_name ?? invite.cv_evaluation?.parsed_name ?? 'Unknown Candidate';
}

function getInviteCandidateEmail(invite: AiInterviewInviteRow) {
  return invite.candidate?.email ?? invite.cv_evaluation?.parsed_email ?? 'No email';
}

export default function AIInterviewer() {
  const { loadProjects } = useStore();
  const [invites, setInvites] = useState<AiInterviewInviteRow[]>([]);
  const [sets, setSets] = useState<Array<AiInterviewSet & { questions: AiInterviewQuestion[] }>>([]);
  const [activeTab, setActiveTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [selectedInvite, setSelectedInvite] = useState<AiInterviewInviteRow | null>(null);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [candidateOptions, setCandidateOptions] = useState<InterviewCandidateOption[]>([]);
  const [loadingCandidateOptions, setLoadingCandidateOptions] = useState(false);
  const [candidateSearch, setCandidateSearch] = useState('');
  const [selectedCandidateOptionKey, setSelectedCandidateOptionKey] = useState('');
  const [selectedInviteSetId, setSelectedInviteSetId] = useState('');
  const [generatingInvite, setGeneratingInvite] = useState(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState('');
  const [showVideoPlayer, setShowVideoPlayer] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [loadingVideo, setLoadingVideo] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const [inviteRows, setRows] = await Promise.all([
        fetchAiInterviewInvites(),
        fetchAiInterviewSets(),
        loadProjects(),
      ]);
      setInvites(inviteRows);
      setSets(setRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI interviews.');
    } finally {
      setLoading(false);
    }
  }, [loadProjects]);

  useEffect(() => {
    void Promise.resolve().then(loadData);
  }, [loadData]);

  async function openInviteModal() {
    setShowInviteModal(true);
    setError(null);
    setNotice(null);
    setGeneratedInviteUrl('');
    setSelectedCandidateOptionKey('');
    setSelectedInviteSetId('');
    setCandidateSearch('');
    setLoadingCandidateOptions(true);
    try {
      const options = await fetchInterviewCandidateOptions();
      setCandidateOptions(options);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load existing candidates.');
    } finally {
      setLoadingCandidateOptions(false);
    }
  }

  function closeInviteModal() {
    setShowInviteModal(false);
    setGeneratedInviteUrl('');
    setGeneratingInvite(false);
  }


  const filteredInvites = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invites.filter((invite) => {
      const statusMatches =
        activeTab === 'all' ||
        (activeTab === 'completed' && invite.status === 'Completed') ||
        (activeTab === 'started' && invite.status === 'Started') ||
        (activeTab === 'notStarted' && invite.status === 'Not Started');

      const searchMatches =
        !q ||
        getInviteCandidateName(invite).toLowerCase().includes(q) ||
        getInviteCandidateEmail(invite).toLowerCase().includes(q) ||
        invite.hiring_project?.title.toLowerCase().includes(q) ||
        invite.interview_set?.name.toLowerCase().includes(q);

      return statusMatches && searchMatches;
    });
  }, [activeTab, invites, search]);

  async function copyInvite(token: string) {
    const url = buildInviteUrl(token);
    await navigator.clipboard.writeText(url);
    setCopiedToken(token);
    window.setTimeout(() => setCopiedToken(null), 1600);
  }

  async function copyGeneratedInvite() {
    if (!generatedInviteUrl) return;
    await navigator.clipboard.writeText(generatedInviteUrl);
    setNotice('Interview link copied.');
  }

  const stats = {
    total: invites.length,
    completed: invites.filter((invite) => invite.status === 'Completed').length,
    started: invites.filter((invite) => invite.status === 'Started').length,
    notStarted: invites.filter((invite) => invite.status === 'Not Started').length,
  };

  const interviewTabs = [
    { id: 'all', label: 'All' },
    { id: 'completed', label: 'Completed' },
    { id: 'started', label: 'Started' },
    { id: 'notStarted', label: 'Not Started' },
  ] as const;

  const filteredCandidateOptions = useMemo(() => {
    const q = candidateSearch.trim().toLowerCase();
    return candidateOptions.filter((option) => {
      if (!q) return true;
      return (
        option.candidate.full_name.toLowerCase().includes(q) ||
        option.candidate.email.toLowerCase().includes(q) ||
        option.project.title.toLowerCase().includes(q)
      );
    });
  }, [candidateOptions, candidateSearch]);

  const selectedCandidateOption = candidateOptions.find((option) => (
    candidateOptionKey(option) === selectedCandidateOptionKey
  )) ?? null;

  const selectedProjectSets = selectedCandidateOption
    ? sets.filter((set) => set.hiring_project_id === selectedCandidateOption.project.id && set.status === 'Active')
    : [];

  async function generateInterviewLink() {
    if (!selectedCandidateOption) {
      setError('Select a candidate before generating the interview link.');
      return;
    }

    setGeneratingInvite(true);
    setError(null);
    setNotice(null);
    setGeneratedInviteUrl('');
    try {
      const selectedSet = selectedInviteSetId
        ? selectedProjectSets.find((set) => set.id === selectedInviteSetId) ?? null
        : selectedProjectSets[0] ?? null;
      const interviewSet = selectedSet ?? await ensureDefaultInterviewSet(selectedCandidateOption.project);
      const invite = await createInterviewInvite({
        candidate_id: selectedCandidateOption.candidate.id,
        hiring_project_id: selectedCandidateOption.project.id,
        cv_evaluation_id: selectedCandidateOption.evaluation.id,
        interview_set_id: interviewSet.id,
      });
      const url = buildInviteUrl(invite.token);
      setGeneratedInviteUrl(url);
      await navigator.clipboard.writeText(url);
      await loadData();
      setNotice('Interview link generated and copied.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate the interview link.');
    } finally {
      setGeneratingInvite(false);
    }
  }

  const selectedAnalysis = selectedInvite?.session?.analysis ?? null;
  const factorEntries = selectedAnalysis?.factorScores
    ? [
        ['Relevance', selectedAnalysis.factorScores.relevance],
        ['Technical', selectedAnalysis.factorScores.technical],
        ['Experience', selectedAnalysis.factorScores.experience],
        ['Communication', selectedAnalysis.factorScores.communication],
        ['Behavioural', selectedAnalysis.factorScores.behavioral],
        ['Evidence', selectedAnalysis.factorScores.evidence],
        ['Consistency', selectedAnalysis.factorScores.consistency],
        ['Motivation', selectedAnalysis.factorScores.motivation],
        ['Risk', selectedAnalysis.factorScores.risk],
      ] as const
    : [];

  function openInviteAnalysis(invite: AiInterviewInviteRow) {
    setSelectedInvite(invite);
  }

  function handleInviteRowKeyDown(event: KeyboardEvent<HTMLTableRowElement>, invite: AiInterviewInviteRow) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openInviteAnalysis(invite);
    }
  }

  async function handleWatchRecording() {
    if (!selectedInvite?.session?.recording_url) return;
    setLoadingVideo(true);
    setError(null);
    try {
      setVideoUrl(await getRecordingSignedUrl(selectedInvite.session.recording_url));
      setShowVideoPlayer(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the recording.');
    } finally {
      setLoadingVideo(false);
    }
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.breadcrumbs}>
          <span>Dashboard</span>
          <ChevronRight size={14} />
          <span className={styles.breadcrumbActive}>AI Interviewer</span>
        </div>

        <div className={styles.titleRow}>
          <div className={styles.titleWrap}>
            <h1>Interview workspace</h1>
            <span className={styles.countBadge}>{invites.length}</span>
            {stats.notStarted > 0 && <span className={styles.newBadge}>+{stats.notStarted} New</span>}
          </div>
          <div className={styles.headerActions}>
            <button className={styles.primaryBtn} onClick={() => void openInviteModal()}>
              <Link2 size={16} />
              Generate interview link
            </button>
          </div>
        </div>
      </div>

      <div className={styles.workspaceSwitch} aria-label="Interview workspace sections">
        <Link to="/ai-interviewer" className={`${styles.workspaceLink} ${styles.workspaceLinkActive}`}>
          AI interviews
        </Link>
        <Link to="/interview-recordings" className={styles.workspaceLink}>
          Recordings & transcripts
        </Link>
        <Link to="/interview-sets" className={styles.workspaceLink}>
          Interview sets
        </Link>
      </div>

      <div className={styles.tabs} role="tablist">
        {interviewTabs.map((tab) => (
          <button
            key={tab.id}
            id={`ai-interviewer-tab-${tab.id}`}
            role="tab"
            type="button"
            aria-selected={activeTab === tab.id}
            aria-controls={`ai-interviewer-panel-${tab.id}`}
            tabIndex={activeTab === tab.id ? 0 : -1}
            className={`${styles.tab} ${activeTab === tab.id ? styles.tabActive : ''}`}
            onClick={() => setActiveTab(tab.id as Tab)}
            onKeyDown={(event) => {
              const currentIndex = interviewTabs.findIndex((item) => item.id === tab.id);
              const nextIndex = event.key === 'ArrowRight'
                ? (currentIndex + 1) % interviewTabs.length
                : event.key === 'ArrowLeft'
                ? (currentIndex - 1 + interviewTabs.length) % interviewTabs.length
                : -1;
              if (nextIndex >= 0) {
                event.preventDefault();
                const nextTab = interviewTabs[nextIndex];
                setActiveTab(nextTab.id as Tab);
                window.requestAnimationFrame(() => {
                  document.getElementById(`ai-interviewer-tab-${nextTab.id}`)?.focus();
                });
              }
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className={styles.statsGrid}>
        {[
          { label: 'Total Invites', value: stats.total, icon: Users },
          { label: 'Completed', value: stats.completed, icon: CheckCircle2 },
          { label: 'Started', value: stats.started, icon: Clock },
          { label: 'Question Sets', value: sets.length, icon: Bot },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <div className={styles.statCard} key={stat.label}>
              <div className={styles.statIcon}><Icon size={20} /></div>
              <div>
                <div className={styles.statLabel}>{stat.label}</div>
                <div className={styles.statValue}>{stat.value}</div>
              </div>
            </div>
          );
        })}
      </div>

      {error && (
        <div className={styles.stateBox}>
          <p>{error}</p>
          <button className={styles.primaryBtn} onClick={loadData}>Retry</button>
        </div>
      )}
      {notice && !error && (
        <div className={styles.noticeBox}>
          <CheckCircle2 size={18} />
          <span>{notice}</span>
        </div>
      )}

      <div
        role="tabpanel"
        id={`ai-interviewer-panel-${activeTab}`}
        aria-labelledby={`ai-interviewer-tab-${activeTab}`}
      >
        {loading ? (
          <div className={styles.stateBox}>
            <Loader2 className={styles.spinner} size={34} />
            <p>Loading AI interviews...</p>
          </div>
        ) : (
          <div className={styles.tableCard}>
          <div className={styles.toolbar}>
            <div className={styles.searchWrap}>
              <Search className={styles.searchIcon} size={15} />
              <input
                className={styles.searchInput}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search candidate, project, or interview set..."
              />
            </div>
            <span className={styles.mutedText}>
              Showing <strong>{filteredInvites.length}</strong> of <strong>{invites.length}</strong>
            </span>
          </div>

          {filteredInvites.length === 0 ? (
            <div className={styles.stateBox}>
              <Users size={40} />
              <h3>No AI interview candidates found</h3>
              <p>Generate invites from a hiring project to see them here.</p>
            </div>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Candidate Info</th>
                    <th>AI Interview Set</th>
                    <th>Hiring Project</th>
                    <th>Status / Score</th>
                    <th>Latest Submission</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvites.map((invite) => {
                    const candidateName = getInviteCandidateName(invite);
                    const candidateEmail = getInviteCandidateEmail(invite);
                    return (
                      <tr
                        key={invite.id}
                        className={styles.clickableRow}
                        onClick={() => openInviteAnalysis(invite)}
                        onKeyDown={(event) => handleInviteRowKeyDown(event, invite)}
                        tabIndex={0}
                        aria-label={`Open interview analysis for ${candidateName}`}
                      >
                        <td>
                          <div className={styles.profileCell}>
                            <div className={styles.avatar}>{initials(candidateName)}</div>
                            <div>
                              <div className={styles.primaryText}>{candidateName}</div>
                              <div className={styles.mutedText}>{candidateEmail}</div>
                            </div>
                          </div>
                        </td>
                        <td>{invite.interview_set?.name ?? 'Default AI Interview'}</td>
                        <td>{invite.hiring_project?.title ?? 'Unknown Project'}</td>
                        <td>
                          <span className={`${styles.status} ${statusClass(invite.status)}`}>{invite.status}</span>
                          {invite.session?.overall_score ? (
                            <span className={styles.score}>
                              {Math.round(invite.session.overall_score)}
                            </span>
                          ) : null}
                        </td>
                        <td>
                          {invite.completed_at
                            ? new Date(invite.completed_at).toLocaleString()
                            : invite.started_at
                              ? new Date(invite.started_at).toLocaleString()
                              : 'Not submitted'}
                        </td>
                        <td>
                          <div className={styles.actions}>
                            <button className={styles.secondaryBtn} onClick={(event) => { event.stopPropagation(); void copyInvite(invite.token); }}>
                              <Copy size={14} />
                              {copiedToken === invite.token ? 'Copied' : 'Copy Link'}
                            </button>
                            <a className={styles.iconBtn} href={buildInviteUrl(invite.token)} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()} aria-label={`Open interview link for ${candidateName}`}>
                              <ExternalLink size={14} />
                            </a>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      </div>

      {showInviteModal && (
        <div className={styles.modalBackdrop} onClick={closeInviteModal}>
          <section className={`${styles.setModal} ${styles.inviteModal}`} onClick={(event) => event.stopPropagation()} aria-modal="true" role="dialog" aria-labelledby="generate-invite-title">
            <header className={styles.modalHeader}>
              <button className={styles.iconBtn} onClick={closeInviteModal} aria-label="Close interview link generator">
                <X size={16} />
              </button>
              <div>
                <h2 id="generate-invite-title">Generate interview link</h2>
                <p>Select an existing candidate. The hiring project comes from their latest CV evaluation, and the interview link is copied after generation.</p>
              </div>
            </header>

            <div className={styles.inviteModalBody}>
              <div className={styles.searchWrap}>
                <Search className={styles.searchIcon} size={15} />
                <input
                  className={styles.searchInput}
                  value={candidateSearch}
                  onChange={(event) => setCandidateSearch(event.target.value)}
                  placeholder="Search candidate, email, or project..."
                />
              </div>

              {loadingCandidateOptions ? (
                <div className={styles.stateBox}>
                  <Loader2 className={styles.spinner} size={30} />
                  <p>Loading candidates...</p>
                </div>
              ) : filteredCandidateOptions.length === 0 ? (
                <div className={styles.stateBox}>
                  <Users size={34} />
                  <h3>No eligible candidates found</h3>
                  <p>Candidates who already have an active interview link are hidden from this list.</p>
                </div>
              ) : (
                <div className={styles.candidatePickerList}>
                  {filteredCandidateOptions.map((option) => {
                    const key = candidateOptionKey(option);
                    const activeSet = sets.find((set) => set.hiring_project_id === option.project.id && set.status === 'Active');
                    const isSelected = key === selectedCandidateOptionKey;
                    return (
                      <button
                        type="button"
                        key={key}
                        className={`${styles.candidatePickCard} ${isSelected ? styles.candidatePickCardActive : ''}`}
                        onClick={() => {
                          setSelectedCandidateOptionKey(key);
                          setSelectedInviteSetId(activeSet?.id ?? '');
                          setGeneratedInviteUrl('');
                        }}
                      >
                        <div className={styles.avatar}>{initials(option.candidate.full_name)}</div>
                        <div>
                          <strong>{option.candidate.full_name}</strong>
                          <span>{option.candidate.email}</span>
                          <small>{option.project.title} - Score {Math.round(option.evaluation.total_score)} - {option.evaluation.status}</small>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedCandidateOption && (
                <div className={styles.inviteSettingsPanel}>
                  <div>
                    <span className={styles.statLabel}>Hiring project</span>
                    <strong>{selectedCandidateOption.project.title}</strong>
                    <p>{selectedCandidateOption.project.department || 'No department'} - {selectedCandidateOption.project.location || 'No location'}</p>
                  </div>
                  <label>
                    Interview set
                    <select value={selectedInviteSetId} onChange={(event) => setSelectedInviteSetId(event.target.value)}>
                      {selectedProjectSets.length === 0 && <option value="">Use default set</option>}
                      {selectedProjectSets.map((set) => (
                        <option key={set.id} value={set.id}>
                          {set.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {generatedInviteUrl && (
                <div className={styles.generatedLinkBox}>
                  <span className={styles.statLabel}>Generated link</span>
                  <code>{generatedInviteUrl}</code>
                  <button className={styles.secondaryBtn} onClick={() => void copyGeneratedInvite()}>
                    <Copy size={14} />
                    Copy link
                  </button>
                </div>
              )}
            </div>

            <footer className={styles.modalFooter}>
              <button className={styles.secondaryBtn} onClick={closeInviteModal}>Cancel</button>
              <button className={styles.primaryBtn} onClick={() => void generateInterviewLink()} disabled={generatingInvite || !selectedCandidateOption}>
                {generatingInvite ? <Loader2 className={styles.spinner} size={16} /> : <Copy size={16} />}
                Generate & copy link
              </button>
            </footer>
          </section>
        </div>
      )}

      {selectedInvite && (
        <div className={styles.drawerBackdrop} onClick={() => setSelectedInvite(null)}>
          <aside
            className={styles.analysisDrawer}
            role="dialog"
            aria-modal="true"
            aria-labelledby="interview-analysis-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className={styles.drawerHeader}>
              <button className={styles.iconBtn} onClick={() => setSelectedInvite(null)} aria-label="Close interview analysis">
                <X size={16} />
              </button>
              <div className={styles.drawerTitleBlock}>
                <span className={styles.drawerEyebrow}>Interview analysis</span>
                <h2 id="interview-analysis-title">{getInviteCandidateName(selectedInvite)}</h2>
                <p>{selectedInvite.hiring_project?.title ?? 'Unknown project'} - {selectedInvite.interview_set?.name ?? 'Default AI interview'}</p>
              </div>
              {selectedInvite.session?.recording_url && (
                <button 
                  className={styles.primaryBtn} 
                  onClick={handleWatchRecording} 
                  aria-label="View Recording"
                  disabled={loadingVideo}
                >
                  {loadingVideo ? <Loader2 className={styles.spinner} size={14} /> : <Video size={14} />}
                  View Recording
                </button>
              )}
            </header>

            <div className={styles.drawerBody}>
              <section className={styles.analysisSummaryCard}>
                <div>
                  <span className={styles.statLabel}>Overall score</span>
                  <strong>{selectedInvite.session?.overall_score != null ? Math.round(selectedInvite.session.overall_score) : '-'}</strong>
                </div>
                <div>
                  <span className={styles.statLabel}>Recommendation</span>
                  <span className={`${styles.recommendationBadge} ${selectedInvite.session?.recommendation ? styles[`recommendation_${selectedInvite.session.recommendation.replace(/\s/g, '')}`] : ''}`}>
                    {selectedInvite.session?.recommendation ?? 'Pending'}
                  </span>
                </div>
                <div>
                  <span className={styles.statLabel}>Confidence</span>
                  <span className={styles.confidenceBadge}>{selectedAnalysis?.confidence ?? '-'}</span>
                </div>
              </section>

              {!selectedInvite.session ? (
                <div className={styles.drawerEmptyState}>
                  <Clock size={32} />
                  <h3>No interview session yet</h3>
                  <p>This candidate has not started the AI interview, so there is no analysis to review.</p>
                </div>
              ) : !selectedAnalysis ? (
                <div className={styles.drawerEmptyState}>
                  <Bot size={32} />
                  <h3>Analysis is not available yet</h3>
                  <p>The interview session exists, but the completion analysis has not been saved yet.</p>
                </div>
              ) : (
                <>
                  <section className={styles.drawerSection}>
                    <h3>Hiring summary</h3>
                    <p>{selectedAnalysis.summary}</p>
                  </section>

                  <section className={styles.scoreGrid}>
                    <div>
                      <span>Communication</span>
                      <strong>{Math.round(selectedAnalysis.communicationScore)}</strong>
                    </div>
                    <div>
                      <span>Role fit</span>
                      <strong>{Math.round(selectedAnalysis.roleFitScore)}</strong>
                    </div>
                    <div>
                      <span>Technical</span>
                      <strong>{Math.round(selectedAnalysis.technicalScore)}</strong>
                    </div>
                  </section>

                  {factorEntries.length > 0 && (
                    <section className={styles.drawerSection}>
                      <h3>Factor scores</h3>
                      <div className={styles.factorGrid}>
                        {factorEntries.map(([label, value]) => (
                          <div key={label} className={styles.factorItem}>
                            <span>{label}</span>
                            <strong>{Math.round(value || 0)}</strong>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  {selectedAnalysis.evidenceSummary && (
                    <section className={styles.drawerSection}>
                      <h3>Evidence summary</h3>
                      <p>{selectedAnalysis.evidenceSummary}</p>
                    </section>
                  )}

                  {selectedAnalysis.roleAlignment && (
                    <section className={styles.drawerSection}>
                      <h3>Role alignment</h3>
                      <p>{selectedAnalysis.roleAlignment}</p>
                    </section>
                  )}

                  {selectedAnalysis.decisionRationale && (
                    <section className={styles.drawerSection}>
                      <h3>Decision rationale</h3>
                      <p>{selectedAnalysis.decisionRationale}</p>
                    </section>
                  )}

                  {selectedAnalysis.skillRatings.length > 0 && (
                    <section className={styles.drawerSection}>
                      <h3>Skill ratings</h3>
                      <div className={styles.skillList}>
                        {selectedAnalysis.skillRatings.map((skill) => (
                          <div key={skill.skill} className={styles.skillItem}>
                            <div>
                              <strong>{skill.skill}</strong>
                              <p>{skill.evidence}</p>
                            </div>
                            <span>{Math.round(skill.score)}</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  <section className={styles.twoColumnAnalysis}>
                    <div className={styles.drawerSection}>
                      <h3>Strengths</h3>
                      <ul>
                        {(selectedAnalysis.strengths.length ? selectedAnalysis.strengths : ['No strengths were captured in the analysis.']).map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div className={styles.drawerSection}>
                      <h3>Concerns</h3>
                      <ul>
                        {(selectedAnalysis.concerns.length ? selectedAnalysis.concerns : ['No concerns were captured in the analysis.']).map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </section>

                  {(selectedAnalysis.riskFlags?.length || selectedAnalysis.evidenceGaps?.length) ? (
                    <section className={styles.twoColumnAnalysis}>
                      <div className={styles.drawerSection}>
                        <h3>Risk flags</h3>
                        <ul>
                          {(selectedAnalysis.riskFlags ?? []).map((item) => <li key={item}>{item}</li>)}
                        </ul>
                      </div>
                      <div className={styles.drawerSection}>
                        <h3>Evidence gaps</h3>
                        <ul>
                          {(selectedAnalysis.evidenceGaps ?? []).map((item) => <li key={item}>{item}</li>)}
                        </ul>
                      </div>
                    </section>
                  ) : null}

                  {selectedAnalysis.suggestedNextSteps.length > 0 && (
                    <section className={styles.drawerSection}>
                      <h3>Suggested next steps</h3>
                      <ul>
                        {selectedAnalysis.suggestedNextSteps.map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    </section>
                  )}

                  {selectedInvite.session.transcript && (
                    <section className={styles.drawerSection}>
                      <h3>Transcript</h3>
                      <pre className={styles.transcriptBlock}>{selectedInvite.session.transcript}</pre>
                    </section>
                  )}
                </>
              )}
            </div>
          </aside>
        </div>
      )}
      {showVideoPlayer && selectedInvite && videoUrl && (
        <div className={styles.modalBackdrop} onClick={() => setShowVideoPlayer(false)}>
          <div className={styles.setModal} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="recording-title" style={{ width: 'min(900px, calc(100vw - 40px))' }}>
            <div className={styles.modalHeader}>
              <div>
                <h2 id="recording-title">
                  Interview Recording - {selectedInvite.candidate?.full_name}
                </h2>
              </div>
              <button className={styles.iconBtn} onClick={() => setShowVideoPlayer(false)} aria-label="Close recording">
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: '24px 28px' }}>
              <video
                style={{ width: '100%', borderRadius: '12px', background: 'black' }}
                controls
                autoPlay
                controlsList="nodownload"
              >
                <source src={videoUrl} type="video/webm" />
                <source src={videoUrl} type="video/mp4" />
                Your browser does not support the video tag.
              </video>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
