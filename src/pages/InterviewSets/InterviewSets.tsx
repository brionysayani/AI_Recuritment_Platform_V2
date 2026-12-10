import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  CheckCircle2,
  ChevronRight,
  Clock,
  Edit3,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import styles from '../AIInterviewer/AIInterviewer.module.css';
import {
  createInterviewSet,
  deleteInterviewSet,
  fetchAiInterviewSets,
  generateRoleBasedInterviewSetDraft,
  updateInterviewSet,
} from '../../services/aiInterview';
import { useStore } from '../../store/useStore';
import type { AiInterviewQuestion, AiInterviewSet, AiInterviewSetStatus, ProjectWithStats } from '../../types/database';

type SetModalStep = 'choice' | 'role' | 'form';
type InterviewSetWithQuestions = AiInterviewSet & { questions: AiInterviewQuestion[] };

function buildRoleQuestionTemplate(project?: ProjectWithStats | null) {
  const title = project?.title || 'this role';
  const skills = project?.required_skills?.filter(Boolean).slice(0, 4).join(', ');

  return [
    `Please introduce yourself and summarize the experience most relevant to ${title}.`,
    `Why are you interested in ${title}, and what makes this role a good next step for you?`,
    skills
      ? `Tell me about a project where you used ${skills}. What was your responsibility and outcome?`
      : `Walk me through one project or responsibility that best matches ${title}.`,
    'Describe a time you handled ambiguity, a difficult stakeholder, or a tight deadline. What did you do?',
    `What would you focus on in your first 90 days if selected for ${title}?`,
  ];
}

function defaultSetName(project?: ProjectWithStats | null) {
  const date = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
  return `${project?.title || 'Role'} - AI Interview, ${date}`;
}

export default function InterviewSets() {
  const { projects, loadProjects } = useStore();
  const [sets, setSets] = useState<InterviewSetWithQuestions[]>([]);
  const [statusFilter, setStatusFilter] = useState<AiInterviewSetStatus>('Active');
  const [loading, setLoading] = useState(true);
  const [savingSet, setSavingSet] = useState(false);
  const [deletingSetId, setDeletingSetId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showSetModal, setShowSetModal] = useState(false);
  const [setModalStep, setSetModalStep] = useState<SetModalStep>('choice');
  const [generatingSet, setGeneratingSet] = useState(false);
  const [formProjectId, setFormProjectId] = useState('');
  const [formName, setFormName] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formDuration, setFormDuration] = useState(20);
  const [formQuestions, setFormQuestions] = useState<string[]>(buildRoleQuestionTemplate());
  const [editingSetId, setEditingSetId] = useState<string | null>(null);

  const selectedProject = projects.find((project) => project.id === formProjectId) ?? null;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [setRows] = await Promise.all([
        fetchAiInterviewSets(undefined, { includeArchived: true }),
        loadProjects(),
      ]);
      setSets(setRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load interview sets.');
    } finally {
      setLoading(false);
    }
  }, [loadProjects]);

  useEffect(() => {
    void Promise.resolve().then(loadData);
  }, [loadData]);

  useEffect(() => {
    if (!showSetModal) return;
    const firstActiveProject = projects.find((project) => project.status === 'Active') ?? projects[0];
    if (!formProjectId && firstActiveProject) {
      setFormProjectId(firstActiveProject.id);
      setFormName(defaultSetName(firstActiveProject));
      setFormDescription(`Structured AI interview set for ${firstActiveProject.title}.`);
      setFormQuestions(buildRoleQuestionTemplate(firstActiveProject));
    }
  }, [formProjectId, projects, showSetModal]);

  const filteredSets = useMemo(() => (
    sets.filter((set) => set.status === statusFilter)
  ), [sets, statusFilter]);

  const counts = {
    Active: sets.filter((set) => set.status === 'Active').length,
    Draft: sets.filter((set) => set.status === 'Draft').length,
    Archived: sets.filter((set) => set.status === 'Archived').length,
  };

  function openSetModal(project?: ProjectWithStats) {
    const baseProject = project ?? projects.find((item) => item.status === 'Active') ?? projects[0] ?? null;
    setEditingSetId(null);
    setSetModalStep('choice');
    setFormProjectId(baseProject?.id ?? '');
    setFormName(defaultSetName(baseProject));
    setFormDescription(baseProject ? `Structured AI interview set for ${baseProject.title}.` : '');
    setFormDuration(20);
    setFormQuestions(buildRoleQuestionTemplate(baseProject));
    setError(null);
    setNotice(null);
    setShowSetModal(true);
  }

  function openEditSetModal(set: InterviewSetWithQuestions) {
    setEditingSetId(set.id);
    setSetModalStep('form');
    setFormProjectId(set.hiring_project_id);
    setFormName(set.name);
    setFormDescription(set.description ?? '');
    setFormDuration(set.duration_minutes);
    setFormQuestions(set.questions.length ? set.questions.map((question) => question.question_text) : buildRoleQuestionTemplate(
      projects.find((project) => project.id === set.hiring_project_id) ?? null
    ));
    setError(null);
    setNotice(null);
    setShowSetModal(true);
  }

  function closeSetModal() {
    setShowSetModal(false);
    setEditingSetId(null);
    setGeneratingSet(false);
    setSetModalStep('choice');
  }

  function startManualSet() {
    const baseProject = projects.find((item) => item.id === formProjectId) ?? projects.find((item) => item.status === 'Active') ?? projects[0] ?? null;
    setEditingSetId(null);
    setFormProjectId(baseProject?.id ?? '');
    setFormName(defaultSetName(baseProject));
    setFormDescription(baseProject ? `Structured AI interview set for ${baseProject.title}.` : '');
    setFormDuration(20);
    setFormQuestions(buildRoleQuestionTemplate(baseProject));
    setError(null);
    setNotice(null);
    setSetModalStep('form');
  }

  function startRoleBasedSet() {
    const baseProject = projects.find((item) => item.id === formProjectId) ?? projects.find((item) => item.status === 'Active') ?? projects[0] ?? null;
    setEditingSetId(null);
    setFormProjectId(baseProject?.id ?? '');
    setError(null);
    setNotice(null);
    setSetModalStep('role');
  }

  async function generateSetFromRole() {
    const project = projects.find((item) => item.id === formProjectId);
    if (!project) {
      setError('Select a hiring role before generating AI interview questions.');
      return;
    }

    setGeneratingSet(true);
    setError(null);
    try {
      const draft = await generateRoleBasedInterviewSetDraft(project);
      setFormName(draft.name || defaultSetName(project));
      setFormDescription(draft.description || `Structured AI interview set for ${project.title}.`);
      setFormDuration(draft.duration_minutes || 20);
      setFormQuestions(draft.questions.map((question) => question.question_text));
      setSetModalStep('form');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate role-based interview set.');
    } finally {
      setGeneratingSet(false);
    }
  }

  function updateProjectForForm(projectId: string) {
    const project = projects.find((item) => item.id === projectId) ?? null;
    setFormProjectId(projectId);
    setFormName(defaultSetName(project));
    setFormDescription(project ? `Structured AI interview set for ${project.title}.` : '');
    setFormQuestions(buildRoleQuestionTemplate(project));
  }

  function updateQuestion(index: number, value: string) {
    setFormQuestions((questions) => questions.map((question, questionIndex) => (
      questionIndex === index ? value : question
    )));
  }

  function removeQuestion(index: number) {
    setFormQuestions((questions) => questions.filter((_, questionIndex) => questionIndex !== index));
  }

  async function saveSet() {
    const cleanQuestions = formQuestions.map((question) => question.trim()).filter(Boolean);

    if (!formProjectId) {
      setError('Select a hiring role before creating the interview set.');
      return;
    }

    if (!formName.trim() || cleanQuestions.length === 0) {
      setError('Enter a set name and at least one interview question.');
      return;
    }

    setSavingSet(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        hiring_project_id: formProjectId,
        name: formName.trim(),
        description: formDescription.trim() || `Structured AI interview set for ${selectedProject?.title ?? 'this role'}.`,
        duration_minutes: formDuration,
        questions: cleanQuestions.map((question_text, index) => ({
          question_text,
          question_type: index === 0 ? 'intro' : index === cleanQuestions.length - 1 ? 'closing' : 'general',
        })),
      };

      if (editingSetId) {
        await updateInterviewSet({ id: editingSetId, ...payload });
      } else {
        await createInterviewSet(payload);
      }

      setShowSetModal(false);
      setEditingSetId(null);
      setStatusFilter('Active');
      await loadData();
      setNotice(editingSetId ? 'Interview set updated.' : 'Interview set created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save interview set.');
    } finally {
      setSavingSet(false);
    }
  }

  async function deleteSet(set: InterviewSetWithQuestions) {
    const confirmed = window.confirm(
      `Delete "${set.name}"? If it has completed or started interviews, it will be archived to preserve historical records.`
    );
    if (!confirmed) return;

    setDeletingSetId(set.id);
    setError(null);
    setNotice(null);
    try {
      const result = await deleteInterviewSet(set.id);
      await loadData();
      setNotice(result.mode === 'archived'
        ? 'Interview set archived because it is linked to interview history.'
        : 'Interview set deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete interview set.');
    } finally {
      setDeletingSetId(null);
    }
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.breadcrumbs}>
          <span>Dashboard</span>
          <ChevronRight size={14} />
          <span>Interviews</span>
          <ChevronRight size={14} />
          <span className={styles.breadcrumbActive}>Interview sets</span>
        </div>

        <div className={styles.titleRow}>
          <div className={styles.titleWrap}>
            <h1>Interview sets</h1>
            <span className={styles.countBadge}>{sets.length}</span>
          </div>
          <div className={styles.headerActions}>
            <button className={styles.primaryBtn} onClick={() => openSetModal()}>
              <Plus size={16} />
              New interview set
            </button>
          </div>
        </div>
      </div>

      <div className={styles.workspaceSwitch} aria-label="Interview workspace sections">
        <Link to="/ai-interviewer" className={styles.workspaceLink}>
          AI interviews
        </Link>
        <Link to="/interview-recordings" className={styles.workspaceLink}>
          Recordings & transcripts
        </Link>
        <Link to="/interview-sets" className={`${styles.workspaceLink} ${styles.workspaceLinkActive}`}>
          Interview sets
        </Link>
      </div>

      <div className={styles.tabs} role="tablist" aria-label="Interview set status filters">
        {(['Active', 'Draft', 'Archived'] as const).map((status) => (
          <button
            key={status}
            type="button"
            role="tab"
            aria-selected={statusFilter === status}
            className={`${styles.tab} ${statusFilter === status ? styles.tabActive : ''}`}
            onClick={() => setStatusFilter(status)}
          >
            {status} ({counts[status]})
          </button>
        ))}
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

      {loading ? (
        <div className={styles.stateBox}>
          <Loader2 className={styles.spinner} size={34} />
          <p>Loading interview sets...</p>
        </div>
      ) : (
        <div className={styles.setsGrid}>
          {filteredSets.length === 0 ? (
            <div className={styles.stateBox}>
              <Bot size={40} />
              <h3>No {statusFilter.toLowerCase()} interview sets</h3>
              <p>Create a role-based set to control exactly what candidates are asked.</p>
              <button className={styles.primaryBtn} onClick={() => openSetModal()}>
                <Plus size={16} />
                Create interview set
              </button>
            </div>
          ) : (
            filteredSets.map((set) => (
              <div className={styles.setCard} key={set.id}>
                <div className={styles.setCardHeader}>
                  <div>
                    <div className={styles.primaryText}>{set.name}</div>
                    <div className={styles.mutedText}>{set.description ?? 'No description'}</div>
                  </div>
                  <div className={styles.setActions}>
                    <button className={styles.iconBtn} onClick={() => openEditSetModal(set)} aria-label={`Edit ${set.name}`} disabled={deletingSetId === set.id}>
                      <Edit3 size={14} />
                    </button>
                    <button className={`${styles.iconBtn} ${styles.dangerIconBtn}`} onClick={() => void deleteSet(set)} aria-label={`Delete ${set.name}`} disabled={deletingSetId === set.id}>
                      {deletingSetId === set.id ? <Loader2 className={styles.spinner} size={14} /> : <Trash2 size={14} />}
                    </button>
                  </div>
                </div>
                <div className={styles.setMeta}>
                  <span className={styles.chip}>{projects.find((project) => project.id === set.hiring_project_id)?.title ?? 'Role linked'}</span>
                  <span className={styles.chip}><Clock size={12} /> {set.duration_minutes} min</span>
                  <span className={styles.chip}>{set.questions.length} questions</span>
                  <span className={styles.chip}>{set.status}</span>
                </div>
                <ol className={styles.questionList}>
                  {set.questions.slice(0, 4).map((question) => (
                    <li key={question.id}>{question.question_text}</li>
                  ))}
                </ol>
              </div>
            ))
          )}
        </div>
      )}

      {showSetModal && (
        <div className={styles.modalBackdrop} onClick={closeSetModal}>
          <section className={styles.setModal} onClick={(event) => event.stopPropagation()} aria-modal="true" role="dialog">
            <header className={styles.modalHeader}>
              <button className={styles.iconBtn} onClick={closeSetModal} aria-label="Close interview set form">
                <X size={16} />
              </button>
              <div>
                <h2>{editingSetId ? 'Edit AI Interview Set' : setModalStep === 'choice' ? 'New AI Interview Set' : setModalStep === 'role' ? 'Generate From Role' : 'Create AI Interview Set'}</h2>
                <p>{editingSetId ? 'Update the role settings and questions. Not-started candidate links using this set will use the latest questions.' : setModalStep === 'choice' ? 'Choose how you want to prepare the interview set.' : setModalStep === 'role' ? 'OpenAI GPT-4o mini will prepare relevant questions from the selected role, then you can review before saving.' : 'Review the set and save it when it is ready to post.'}</p>
              </div>
            </header>

            {setModalStep === 'choice' && !editingSetId && (
              <div className={styles.creationChoiceGrid}>
                <button className={styles.creationChoiceCard} onClick={startRoleBasedSet}>
                  <span><Sparkles size={24} /></span>
                  <strong>Based on the role</strong>
                  <p>Pick a hiring role and generate a protected, role-relevant question set with OpenAI GPT-4o mini.</p>
                </button>
                <button className={styles.creationChoiceCard} onClick={startManualSet}>
                  <span><Edit3 size={24} /></span>
                  <strong>Manual entry</strong>
                  <p>Start from editable fields and write or paste your own interview questions.</p>
                </button>
              </div>
            )}

            {setModalStep === 'role' && !editingSetId && (
              <div className={styles.roleGeneratorCard}>
                <label>
                  Hiring role
                  <select value={formProjectId} onChange={(event) => setFormProjectId(event.target.value)}>
                    <option value="">Select role</option>
                    {projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.title}
                      </option>
                    ))}
                  </select>
                </label>
                {selectedProject && (
                  <div className={styles.rolePreview}>
                    <strong>{selectedProject.title}</strong>
                    <span>{selectedProject.department || 'No department'} · {selectedProject.required_experience_years ?? 0}+ years</span>
                    <p>{selectedProject.required_skills?.slice(0, 6).join(', ') || 'No required skills configured'}</p>
                  </div>
                )}
                <div className={styles.aiProtectionNote}>
                  The generator uses only hiring-role fields and returns a reviewable draft. Sensitive or protected-class questions are blocked by prompt guardrails.
                </div>
                <div className={styles.modalFooterInline}>
                  <button className={styles.secondaryBtn} onClick={() => setSetModalStep('choice')}>Back</button>
                  <button className={styles.primaryBtn} onClick={generateSetFromRole} disabled={generatingSet || !formProjectId}>
                    {generatingSet ? <Loader2 className={styles.spinner} size={16} /> : <Sparkles size={16} />}
                    Generate questions
                  </button>
                </div>
              </div>
            )}

            {setModalStep === 'form' && (
              <div className={styles.modalGrid}>
                <div className={styles.formPanel}>
                  <label>
                    Hiring role
                    <select value={formProjectId} onChange={(event) => updateProjectForForm(event.target.value)}>
                      <option value="">Select role</option>
                      {projects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.title}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    AI interview set name
                    <input value={formName} onChange={(event) => setFormName(event.target.value)} placeholder="Sales Expert - AI Interview" />
                  </label>

                  <div className={styles.inlineFields}>
                    <label>
                      Duration
                      <input
                        type="number"
                        min={5}
                        max={90}
                        value={formDuration}
                        onChange={(event) => setFormDuration(Math.max(5, Number(event.target.value) || 20))}
                      />
                    </label>
                    <label>
                      Status
                      <input value="Active" readOnly />
                    </label>
                  </div>

                  <label>
                    Description
                    <textarea value={formDescription} onChange={(event) => setFormDescription(event.target.value)} rows={3} />
                  </label>
                </div>

                <div className={styles.formPanel}>
                  <div className={styles.questionHeader}>
                    <div>
                      <h3>Interview questions</h3>
                      <p>Questions are asked in this order and saved to the candidate transcript.</p>
                    </div>
                    <button className={styles.secondaryBtn} onClick={() => setFormQuestions((questions) => [...questions, ''])}>
                      <Plus size={14} />
                      Add question
                    </button>
                  </div>

                  <div className={styles.questionEditorList}>
                    {formQuestions.map((question, index) => (
                      <div className={styles.questionEditor} key={`${index}-${formQuestions.length}`}>
                        <span>{index + 1}</span>
                        <textarea value={question} onChange={(event) => updateQuestion(index, event.target.value)} rows={2} />
                        <button className={styles.iconBtn} onClick={() => removeQuestion(index)} aria-label="Remove question">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {error && <div className={styles.inlineError}>{error}</div>}

            {setModalStep === 'form' && (
              <footer className={styles.modalFooter}>
                {!editingSetId && <button className={styles.secondaryBtn} onClick={() => setSetModalStep('choice')}>Back</button>}
                <button className={styles.secondaryBtn} onClick={closeSetModal}>Cancel</button>
                <button className={styles.primaryBtn} onClick={saveSet} disabled={savingSet}>
                  {savingSet ? <Loader2 className={styles.spinner} size={16} /> : editingSetId ? <CheckCircle2 size={16} /> : <Plus size={16} />}
                  {editingSetId ? 'Update interview set' : 'Save interview set'}
                </button>
              </footer>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
