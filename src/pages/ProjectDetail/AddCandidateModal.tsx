import React, { useEffect, useRef, useState } from 'react';
import styles from './AddCandidateModal.module.css';
import { X, Upload, User, Loader2, CheckCircle, UserCheck } from 'lucide-react';
import { useStore } from '../../store/useStore';
import { evaluateCv, fetchExistingCandidates } from '../../services/cvEvaluation';
import { useModalBehavior } from '../../hooks/useModalBehavior';

interface Props {
  onClose: () => void;
  projectId: string;
}

type AddMode = 'upload' | 'existing' | 'manual';
const ACCEPTED_MIME = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
const ACCEPTED_EXT = ['.pdf', '.doc', '.docx'];
const MAX_FILE_SIZE_MB = 10;

function validateResume(file: File) {
  const hasValidType = ACCEPTED_MIME.includes(file.type) || ACCEPTED_EXT.some((ext) => file.name.toLowerCase().endsWith(ext));
  if (!hasValidType) return 'Upload a PDF, DOC, or DOCX resume.';
  if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) return `Resume must be ${MAX_FILE_SIZE_MB}MB or smaller.`;
  return null;
}

export default function AddCandidateModal({ onClose, projectId }: Props) {
  const modalRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<AddMode>('upload');
  const [loading, setLoading] = useState(false);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const { addCandidate, linkExistingCandidate, loadProjectDetail } = useStore();
  const [existingCandidates, setExistingCandidates] = useState<Array<{
    id: string;
    full_name: string;
    email: string;
    phone: string | null;
    location: string | null;
  }>>([]);
  const [selectedCandidateId, setSelectedCandidateId] = useState('');

  useModalBehavior(modalRef, {
    onClose,
    initialFocusRef: closeButtonRef,
    closeOnEscape: !loading,
  });

  // Upload mode state
  const [file, setFile] = useState<File | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadExisting() {
      if (mode !== 'existing') return;

      setLoadingExisting(true);
      setError(null);
      try {
        const candidates = await fetchExistingCandidates();
        if (!cancelled) setExistingCandidates(candidates);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load existing candidates.');
        }
      } finally {
        if (!cancelled) setLoadingExisting(false);
      }
    }

    loadExisting();

    return () => {
      cancelled = true;
    };
  }, [mode]);

  // Manual mode state
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    location: '',
    linkedinUrl: '',
    experienceYears: '',
    resume: null as File | null,
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const selected = e.target.files[0];
      const validationError = validateResume(selected);
      setError(validationError);
      setFile(validationError ? null : selected);
    }
  };

  const handleManualResumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const selected = e.target.files[0];
      const validationError = validateResume(selected);
      setError(validationError);
      setFormData({ ...formData, resume: validationError ? null : selected });
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Please select a resume file');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await evaluateCv(file, projectId);
      await loadProjectDetail(projectId);
      setSuccess(true);
      window.setTimeout(onClose, 900);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload and evaluate resume. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!formData.firstName || !formData.lastName || !formData.email) {
      setError('Please fill in all required fields');
      return;
    }

    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(formData.email)) {
      setError('Please enter a valid email address');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await addCandidate(projectId, {
        firstName: formData.firstName,
        lastName: formData.lastName,
        email: formData.email,
        phone: formData.phone,
        location: formData.location,
        linkedinUrl: formData.linkedinUrl,
        experienceYears: formData.experienceYears ? parseInt(formData.experienceYears) : undefined,
      });
      
      setSuccess(true);
      
      // Close modal after a short delay to show success
      setTimeout(() => {
        onClose();
      }, 1000);
    } catch (err: any) {
      console.error('Error adding candidate:', err);
      setError(err.message || 'Failed to add candidate. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleExistingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedCandidateId) {
      setError('Please select a candidate to add to this project.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await linkExistingCandidate(projectId, selectedCandidateId);
      setSuccess(true);
      window.setTimeout(onClose, 900);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to link candidate. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className={styles.overlay} onClick={loading ? undefined : onClose}></div>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="add-candidate-title" ref={modalRef} tabIndex={-1}>
        <div className={styles.modalHeader}>
          <h2 id="add-candidate-title">Add Candidate</h2>
          <button ref={closeButtonRef} className={styles.closeBtn} onClick={onClose} disabled={loading} aria-label="Close add candidate dialog">
            <X size={20} />
          </button>
        </div>

        {/* Mode Selector */}
        <div className={styles.modeSelector}>
          <button
            className={`${styles.modeBtn} ${mode === 'upload' ? styles.modeBtnActive : ''}`}
            onClick={() => setMode('upload')}
            type="button"
            aria-pressed={mode === 'upload'}
          >
            <Upload size={18} />
            <span>Upload Resume</span>
          </button>
          <button
            className={`${styles.modeBtn} ${mode === 'manual' ? styles.modeBtnActive : ''}`}
            onClick={() => setMode('manual')}
            type="button"
            aria-pressed={mode === 'manual'}
          >
            <User size={18} />
            <span>Enter Manually</span>
          </button>
          <button
            className={`${styles.modeBtn} ${mode === 'existing' ? styles.modeBtnActive : ''}`}
            onClick={() => setMode('existing')}
            type="button"
            aria-pressed={mode === 'existing'}
          >
            <UserCheck size={18} />
            <span>Use Existing</span>
          </button>
        </div>

        {error && (
          <div className={styles.errorBanner}>
            {error}
          </div>
        )}

        {success && (
          <div className={styles.successBanner}>
            <CheckCircle size={16} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '6px' }} />
            {mode === 'upload'
              ? 'Resume evaluated successfully!'
              : mode === 'existing'
              ? 'Candidate linked successfully!'
              : 'Candidate added successfully!'}
          </div>
        )}

        {/* Upload Mode */}
        {mode === 'upload' && (
          <form onSubmit={handleUploadSubmit} className={styles.form}>
            <div className={styles.uploadArea}>
              <input
                type="file"
                id="resume-upload"
                accept=".pdf,.doc,.docx"
                onChange={handleFileChange}
                className={styles.fileInput}
              />
              <label htmlFor="resume-upload" className={styles.uploadLabel}>
                <Upload size={40} className={styles.uploadIcon} />
                <h3>Drop resume here or click to browse</h3>
                <p>Supports PDF, DOC, DOCX (Max 10MB)</p>
                {file && (
                  <div className={styles.selectedFile}>
                    <CheckCircle size={16} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '6px' }} />
                    <span>{file.name}</span>
                  </div>
                )}
              </label>
            </div>

            <div className={styles.uploadInfo}>
              <p>Our AI will automatically extract:</p>
              <ul>
                <li>Contact information</li>
                <li>Work experience and skills</li>
                <li>Education background</li>
                <li>Match score against job requirements</li>
              </ul>
            </div>

            <div className={styles.formFooter}>
              <button type="button" className={styles.cancelBtn} onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className={styles.submitBtn} disabled={loading || !file}>
                {loading ? (
                  <>
                    <Loader2 size={16} className={styles.spinner} />
                    Processing...
                  </>
                ) : (
                  'Upload & Evaluate'
                )}
              </button>
            </div>
          </form>
        )}

        {/* Existing Candidate Mode */}
        {mode === 'existing' && (
          <form onSubmit={handleExistingSubmit} className={styles.form}>
            <div className={styles.inputGroupFull}>
              <label htmlFor="existing-candidate">Candidate</label>
              {loadingExisting ? (
                <div className={styles.loadingPanel}>
                  <Loader2 size={18} className={styles.spinner} />
                  <span>Loading candidates...</span>
                </div>
              ) : existingCandidates.length === 0 ? (
                <div className={styles.emptyPanel}>No existing candidates are available.</div>
              ) : (
                <select
                  id="existing-candidate"
                  className={styles.selectInput}
                  value={selectedCandidateId}
                  onChange={(e) => setSelectedCandidateId(e.target.value)}
                >
                  <option value="">Choose candidate...</option>
                  {existingCandidates.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.full_name} ({candidate.email})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {selectedCandidateId && (
              <div className={styles.linkPreview}>
                <CheckCircle size={16} />
                <span>This will add the candidate to the project pipeline with a New status.</span>
              </div>
            )}

            <div className={styles.formFooter}>
              <button type="button" className={styles.cancelBtn} onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className={styles.submitBtn} disabled={loading || loadingExisting || !selectedCandidateId}>
                {loading ? (
                  <>
                    <Loader2 size={16} className={styles.spinner} />
                    Linking...
                  </>
                ) : (
                  'Add to Project'
                )}
              </button>
            </div>
          </form>
        )}

        {/* Manual Mode */}
        {mode === 'manual' && (
          <form onSubmit={handleManualSubmit} className={styles.form}>
            <div className={styles.formGrid}>
              <div className={styles.inputGroup}>
                <label>
                  First Name <span className={styles.req}>*</span>
                </label>
                <input
                  type="text"
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                  placeholder="John"
                  required
                />
              </div>

              <div className={styles.inputGroup}>
                <label>
                  Last Name <span className={styles.req}>*</span>
                </label>
                <input
                  type="text"
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  placeholder="Doe"
                  required
                />
              </div>

              <div className={styles.inputGroup}>
                <label>
                  Email <span className={styles.req}>*</span>
                </label>
                <input
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="john.doe@example.com"
                  required
                />
              </div>

              <div className={styles.inputGroup}>
                <label>Phone</label>
                <input
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="+91 98765 43210"
                />
              </div>

              <div className={styles.inputGroup}>
                <label>Location</label>
                <input
                  type="text"
                  value={formData.location}
                  onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                  placeholder="Mumbai, India"
                />
              </div>

              <div className={styles.inputGroup}>
                <label>Years of Experience</label>
                <input
                  type="number"
                  value={formData.experienceYears}
                  onChange={(e) => setFormData({ ...formData, experienceYears: e.target.value })}
                  placeholder="5"
                  min="0"
                />
              </div>
            </div>

            <div className={styles.inputGroupFull}>
              <label>LinkedIn URL</label>
              <input
                type="url"
                value={formData.linkedinUrl}
                onChange={(e) => setFormData({ ...formData, linkedinUrl: e.target.value })}
                placeholder="https://linkedin.com/in/johndoe"
              />
            </div>

            <div className={styles.inputGroupFull}>
              <label>Resume (Optional)</label>
              <input
                type="file"
                accept=".pdf,.doc,.docx"
                onChange={handleManualResumeChange}
                className={styles.fileInputSmall}
              />
              {formData.resume && (
                <div className={styles.fileNameDisplay}>
                  <CheckCircle size={14} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '6px' }} />
                  {formData.resume.name}
                </div>
              )}
            </div>

            <div className={styles.formFooter}>
              <button type="button" className={styles.cancelBtn} onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className={styles.submitBtn} disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 size={16} className={styles.spinner} />
                    Adding...
                  </>
                ) : (
                  'Add Candidate'
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}
