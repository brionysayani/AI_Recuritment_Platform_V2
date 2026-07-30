import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import styles from './ProjectSettings.module.css';
import { Save, Loader2, Trash2, Archive, AlertTriangle, X } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { useModalBehavior } from '../../hooks/useModalBehavior';
import type { JobType, ProjectStatus } from '../../types/database';

type PendingAction = 'archive' | 'delete' | null;

function cleanNullable(value: string) {
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function parseSkills(value: string) {
  return value
    .split(',')
    .map((skill) => skill.trim())
    .filter(Boolean);
}

export default function ProjectSettings() {
  const navigate = useNavigate();
  const { activeProject, updateProject, closeProject, deleteProject } = useStore();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [formData, setFormData] = useState({
    title: activeProject?.title || '',
    department: activeProject?.department || '',
    location: activeProject?.location || '',
    jobType: activeProject?.job_type || 'Full-time',
    experienceYears: activeProject?.required_experience_years || 0,
    education: activeProject?.required_education || '',
    description: activeProject?.description || '',
    skills: activeProject?.required_skills?.join(', ') || '',
    status: activeProject?.status || 'Active',
  });

  useEffect(() => {
    setFormData({
      title: activeProject?.title || '',
      department: activeProject?.department || '',
      location: activeProject?.location || '',
      jobType: activeProject?.job_type || 'Full-time',
      experienceYears: activeProject?.required_experience_years || 0,
      education: activeProject?.required_education || '',
      description: activeProject?.description || '',
      skills: activeProject?.required_skills?.join(', ') || '',
      status: activeProject?.status || 'Active',
    });
    setMessage(null);
  }, [activeProject]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    if (!formData.title.trim()) {
      setMessage({ type: 'error', text: 'Project title is required.' });
      return;
    }

    setLoading(true);
    setMessage(null);
    
    try {
      await updateProject(activeProject.id, {
        title: formData.title.trim(),
        department: cleanNullable(formData.department),
        location: cleanNullable(formData.location),
        job_type: formData.jobType as JobType,
        required_experience_years: Number(formData.experienceYears) || 0,
        required_education: cleanNullable(formData.education),
        description: cleanNullable(formData.description),
        required_skills: parseSkills(formData.skills),
        status: formData.status as ProjectStatus,
      });
      setMessage({ type: 'success', text: 'Project settings saved.' });
    } catch (error: any) {
      setMessage({ type: 'error', text: error.message || 'Failed to save project settings.' });
    } finally {
      setLoading(false);
    }
  };

  const handleArchive = async () => {
    if (!activeProject) return;
    setLoading(true);
    setMessage(null);
    try {
      await closeProject(activeProject.id);
      setPendingAction(null);
      setMessage({ type: 'success', text: 'Project closed and preserved for reporting.' });
    } catch (error: any) {
      setMessage({ type: 'error', text: error.message || 'Failed to close project.' });
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!activeProject) return;
    setLoading(true);
    setMessage(null);
    try {
      await deleteProject(activeProject.id);
      setPendingAction(null);
      navigate('/dashboard', { replace: true });
    } catch (error: any) {
      setMessage({ type: 'error', text: error.message || 'Failed to delete project.' });
    } finally {
      setLoading(false);
    }
  };

  const canDelete = activeProject ? deleteConfirmText.trim() === activeProject.title : false;

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div>
          <h2>Project Settings</h2>
          <p>Manage your hiring project configuration and requirements</p>
        </div>
      </div>

      {message && (
        <div className={`${styles.banner} ${message.type === 'success' ? styles.bannerSuccess : styles.bannerError}`} role={message.type === 'error' ? 'alert' : 'status'}>
          {message.text}
        </div>
      )}

      <form onSubmit={handleSave} className={styles.form}>
        {/* Basic Information */}
        <div className={styles.section}>
          <h3>Basic Information</h3>
          
          <div className={styles.formGrid}>
            <div className={styles.inputGroup}>
              <label>
                Project Title <span className={styles.req}>*</span>
              </label>
              <input
                type="text"
                name="title"
                value={formData.title}
                onChange={handleChange}
                placeholder="e.g., Senior Full Stack Developer"
                required
              />
            </div>

            <div className={styles.inputGroup}>
              <label>Department</label>
              <input
                type="text"
                name="department"
                value={formData.department}
                onChange={handleChange}
                placeholder="e.g., Engineering"
              />
            </div>

            <div className={styles.inputGroup}>
              <label>Location</label>
              <input
                type="text"
                name="location"
                value={formData.location}
                onChange={handleChange}
                placeholder="e.g., Mumbai, India"
              />
            </div>

            <div className={styles.inputGroup}>
              <label>Job Type</label>
              <select name="jobType" value={formData.jobType} onChange={handleChange}>
                <option value="Full-time">Full-time</option>
                <option value="Part-time">Part-time</option>
                <option value="Contract">Contract</option>
                <option value="Internship">Internship</option>
              </select>
            </div>

            <div className={styles.inputGroup}>
              <label>Required Experience (Years)</label>
              <input
                type="number"
                name="experienceYears"
                value={formData.experienceYears}
                onChange={handleChange}
                min="0"
                placeholder="e.g., 5"
              />
            </div>

            <div className={styles.inputGroup}>
              <label>Project Status</label>
              <select name="status" value={formData.status} onChange={handleChange}>
                <option value="Active">Active</option>
                <option value="Paused">Paused</option>
                <option value="Closed">Closed</option>
              </select>
            </div>
          </div>
        </div>

        {/* Job Requirements */}
        <div className={styles.section}>
          <h3>Job Requirements</h3>
          
          <div className={styles.inputGroupFull}>
            <label>Required Skills (comma-separated)</label>
            <input
              type="text"
              name="skills"
              value={formData.skills}
              onChange={handleChange}
              placeholder="e.g., React, TypeScript, Node.js, AWS"
            />
            <span className={styles.helpText}>
              Enter skills separated by commas. These will be used for candidate matching.
            </span>
          </div>

          <div className={styles.inputGroupFull}>
            <label>Education Requirements</label>
            <input
              type="text"
              name="education"
              value={formData.education}
              onChange={handleChange}
              placeholder="e.g., Bachelor's in Computer Science or equivalent"
            />
          </div>

          <div className={styles.inputGroupFull}>
            <label>Job Description</label>
            <textarea
              name="description"
              value={formData.description}
              onChange={handleChange}
              rows={10}
              placeholder="Enter detailed job description, responsibilities, and requirements..."
            />
          </div>
        </div>

        {/* Actions */}
        <div className={styles.formActions}>
          <button type="submit" className={styles.saveBtn} disabled={loading}>
            {loading ? (
              <>
                <Loader2 size={18} className={styles.spinner} />
                Saving...
              </>
            ) : (
              <>
                <Save size={18} />
                Save Changes
              </>
            )}
          </button>
        </div>
      </form>

      {/* Danger Zone */}
      <div className={styles.dangerZone}>
        <h3>Danger Zone</h3>
        <p>Irreversible actions that affect this project</p>
        
        <div className={styles.dangerActions}>
          <button 
            className={styles.archiveBtn} 
            onClick={() => setPendingAction('archive')}
            disabled={loading}
          >
            <Archive size={18} />
            Close Project
          </button>
          
          <button 
            className={styles.deleteBtn} 
            onClick={() => {
              setDeleteConfirmText('');
              setPendingAction('delete');
            }}
            disabled={loading}
          >
            <Trash2 size={18} />
            Delete Project
          </button>
        </div>
      </div>

      {pendingAction && activeProject && (
        <ProjectActionDialog
          action={pendingAction}
          projectTitle={activeProject.title}
          loading={loading}
          deleteConfirmText={deleteConfirmText}
          canDelete={canDelete}
          onDeleteConfirmTextChange={setDeleteConfirmText}
          onCancel={() => setPendingAction(null)}
          onConfirm={pendingAction === 'archive' ? handleArchive : handleDelete}
        />
      )}
    </div>
  );
}

function ProjectActionDialog({
  action,
  projectTitle,
  loading,
  deleteConfirmText,
  canDelete,
  onDeleteConfirmTextChange,
  onCancel,
  onConfirm,
}: {
  action: Exclude<PendingAction, null>;
  projectTitle: string;
  loading: boolean;
  deleteConfirmText: string;
  canDelete: boolean;
  onDeleteConfirmTextChange: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const modalRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useModalBehavior(modalRef, {
    onClose: onCancel,
    initialFocusRef: action === 'delete' ? inputRef : undefined,
    closeOnEscape: !loading,
  });

  const isDelete = action === 'delete';
  const title = isDelete ? 'Delete project?' : 'Close project?';
  const confirmLabel = isDelete ? 'Delete Project' : 'Close Project';
  const disabled = loading || (isDelete && !canDelete);

  return (
    <div className={styles.confirmOverlay} onMouseDown={loading ? undefined : onCancel}>
      <div
        className={styles.confirmDialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-action-title"
        ref={modalRef}
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className={styles.confirmClose} onClick={onCancel} disabled={loading} aria-label="Close confirmation">
          <X size={16} />
        </button>
        <div className={isDelete ? styles.confirmIconDanger : styles.confirmIconWarn}>
          <AlertTriangle size={22} />
        </div>
        <h3 id="project-action-title">{title}</h3>
        <p>
          {isDelete
            ? 'This permanently removes the project when database constraints allow it. Projects with hiring history should be closed instead.'
            : 'This marks the project as Closed while preserving candidates, evaluations, job posts, interviews, and reporting history.'}
        </p>
        {isDelete && (
          <label className={styles.confirmInputGroup}>
            Type the project title to confirm
            <input
              ref={inputRef}
              value={deleteConfirmText}
              onChange={(event) => onDeleteConfirmTextChange(event.target.value)}
              placeholder={projectTitle}
              disabled={loading}
            />
          </label>
        )}
        <div className={styles.confirmActions}>
          <button className={styles.cancelBtn} onClick={onCancel} disabled={loading}>Cancel</button>
          <button
            className={isDelete ? styles.deleteBtn : styles.archiveBtn}
            onClick={onConfirm}
            disabled={disabled}
          >
            {loading ? <Loader2 size={16} className={styles.spinner} /> : isDelete ? <Trash2 size={16} /> : <Archive size={16} />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
