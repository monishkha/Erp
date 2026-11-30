import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Archive,
  ArrowRightLeft,
  ArrowUpCircle,
  BookOpen,
  CalendarClock,
  Check,
  Download,
  Edit3,
  Eye,
  FileText,
  GraduationCap,
  Plus,
  UserPlus,
  X,
} from 'lucide-react';
import {
  createSchoolRecord,
  deleteSchoolRecord,
  listSchoolSubcollection,
  provisionSchoolMember,
  updateSchoolRecord,
} from '../../lib/erpDb';
import { downloadCsv, downloadXlsx, generateReportCardPdf } from '../../lib/exports';
import { AttachmentItem, DEFAULT_ROLE_TEMPLATES, flattenPermissionMatrix, PortalSession, SchoolEntityDoc } from '../../lib/types';
import {
  AttachmentGalleryModal,
  ConfirmDialog,
  CustomFieldInputs,
  DataTable,
  formatMoney,
  Modal,
  MultiAttachmentInput,
  StatusBadge,
} from '../../components/UiPrimitives';

export function StudentsView({
  session,
  authUser,
  notify,
  restrictedClassIds,
}: {
  session: PortalSession;
  authUser: User;
  notify: (msg: string, type?: 'success' | 'error') => void;
  restrictedClassIds?: string[];
}) {
  const [students, setStudents] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [classes, setClasses] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [customFields, setCustomFields] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [attendance, setAttendance] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [fees, setFees] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [results, setResults] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [exams, setExams] = useState<Array<SchoolEntityDoc<any>>>([]);

  const [classFilter, setClassFilter] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<SchoolEntityDoc<any> | null>(null);
  const [profileStudent, setProfileStudent] = useState<SchoolEntityDoc<any> | null>(null);
  const [galleryTarget, setGalleryTarget] = useState<{ title: string; items: AttachmentItem[] } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{ student: SchoolEntityDoc<any>; type: 'archive' | 'delete' } | null>(null);
  const [promoteModal, setPromoteModal] = useState<{ student: SchoolEntityDoc<any>; mode: 'promote' | 'transfer' } | null>(null);
  const [targetClassId, setTargetClassId] = useState('');
  const [transferNotes, setTransferNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const emptyForm = {
    name: '',
    admissionNo: '',
    rollNo: '',
    classId: '',
    section: '',
    gender: 'Male',
    dob: '',
    phone: '',
    address: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: '',
    guardianPassword: '',
    attachments: [] as AttachmentItem[],
    custom: {} as Record<string, any>,
  };
  const [form, setForm] = useState(emptyForm);

  async function load() {
    const [st, cl, cf, att, fe, res, ex] = await Promise.all([
      listSchoolSubcollection(session.schoolId, 'students', authUser),
      listSchoolSubcollection(session.schoolId, 'classes', authUser),
      listSchoolSubcollection(session.schoolId, 'custom_fields', authUser),
      listSchoolSubcollection(session.schoolId, 'attendance', authUser),
      listSchoolSubcollection(session.schoolId, 'fees', authUser),
      listSchoolSubcollection(session.schoolId, 'exam_results', authUser),
      listSchoolSubcollection(session.schoolId, 'exams', authUser),
    ]);
    setStudents(st);
    setClasses(cl);
    setCustomFields(cf);
    setAttendance(att);
    setFees(fe);
    setResults(res);
    setExams(ex);
  }

  useEffect(() => {
    load();
  }, [session.schoolId]);

  const visibleClasses = useMemo(() => {
    if (!restrictedClassIds) return classes;
    return classes.filter((c) => restrictedClassIds.includes(c.id));
  }, [classes, restrictedClassIds]);

  const visible = useMemo(() => {
    return students.filter((s) => {
      if (!showArchived && (s.status === 'ARCHIVED' || s.status === 'TRANSFERRED')) return false;
      if (restrictedClassIds && !restrictedClassIds.includes(s.payload?.classId || '')) return false;
      if (classFilter && s.payload?.classId !== classFilter) return false;
      return true;
    });
  }, [students, classFilter, showArchived, restrictedClassIds]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setFormOpen(true);
  }

  function openEdit(st: SchoolEntityDoc<any>) {
    setEditing(st);
    setForm({
      name: st.payload?.name || '',
      admissionNo: st.payload?.admissionNo || '',
      rollNo: st.payload?.rollNo || '',
      classId: st.payload?.classId || '',
      section: st.payload?.section || '',
      gender: st.payload?.gender || 'Male',
      dob: st.payload?.dob || '',
      phone: st.payload?.phone || '',
      address: st.payload?.address || '',
      guardianName: st.payload?.guardianName || '',
      guardianPhone: st.payload?.guardianPhone || '',
      guardianEmail: st.payload?.guardianEmail || '',
      guardianPassword: '',
      attachments: Array.isArray(st.payload?.attachments) ? st.payload.attachments : [],
      custom: st.payload?.custom || {},
    });
    setFormOpen(true);
  }

  async function saveStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      const cls = classes.find((c) => c.id === form.classId);
      const effectiveSection = (form.section || cls?.payload?.section || '').trim();
      const className = cls ? `${cls.payload?.name} ${effectiveSection}`.trim() : '';
      const payload = {
        name: form.name.trim(),
        admissionNo: form.admissionNo.trim() || `ADM-${Date.now().toString().slice(-5)}`,
        rollNo: form.rollNo.trim(),
        classId: form.classId,
        section: effectiveSection,
        className,
        gender: form.gender,
        dob: form.dob,
        phone: form.phone.trim(),
        address: form.address.trim(),
        guardianName: form.guardianName.trim(),
        guardianPhone: form.guardianPhone.trim(),
        guardianEmail: form.guardianEmail.trim().toLowerCase(),
        attachments: form.attachments,
        custom: form.custom,
      };

      let studentId = editing?.id || '';
      if (editing) {
        await updateSchoolRecord({
          schoolId: session.schoolId,
          subcollection: 'students',
          docId: editing.id,
          fullPayload: payload,
          userEmail: payload.guardianEmail || null,
          authUser,
          auditAction: 'STUDENT_UPDATED',
          actorName: session.name,
        });
        notify('Student record updated.');
      } else {
        const created = await createSchoolRecord({
          schoolId: session.schoolId,
          subcollection: 'students',
          recordType: 'student',
          userEmail: payload.guardianEmail || null,
          payload,
          authUser,
          auditAction: 'STUDENT_CREATED',
          actorName: session.name,
        });
        studentId = created.id;

        // If guardian email + password supplied, provision linked Parent Portal account
        if (payload.guardianEmail && form.guardianPassword.length >= 6) {
          const parentTpl = DEFAULT_ROLE_TEMPLATES.find((r) => r.key === 'parent')!;
          await provisionSchoolMember({
            schoolId: session.schoolId,
            authUser,
            name: payload.guardianName || `Parent of ${payload.name}`,
            email: payload.guardianEmail,
            phone: payload.guardianPhone,
            password: form.guardianPassword,
            roleKey: 'parent',
            roleName: 'Parent / Guardian',
            permissions: flattenPermissionMatrix(parentTpl.matrix),
            permissionMatrix: parentTpl.matrix,
            linkedStudentIds: [studentId],
            actorName: session.name,
          });
        }
        notify('Student enrolled successfully.');
      }
      setFormOpen(false);
      await load();
    } catch (err: any) {
      notify(err?.message || 'Unable to save student.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function executeArchiveOrDelete() {
    if (!confirmAction) return;
    setBusy(true);
    try {
      if (confirmAction.type === 'archive') {
        await updateSchoolRecord({
          schoolId: session.schoolId,
          subcollection: 'students',
          docId: confirmAction.student.id,
          status: 'ARCHIVED',
          authUser,
          auditAction: 'STUDENT_ARCHIVED',
          actorName: session.name,
        });
        notify('Student archived.');
      } else {
        await deleteSchoolRecord({
          schoolId: session.schoolId,
          subcollection: 'students',
          docId: confirmAction.student.id,
          authUser,
          actorName: session.name,
        });
        notify('Student deleted permanently.');
      }
      setConfirmAction(null);
      await load();
    } catch (err: any) {
      notify(err?.message || 'Action failed.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function executePromoteOrTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!promoteModal) return;
    setBusy(true);
    try {
      const { student, mode } = promoteModal;
      if (mode === 'promote') {
        const cls = classes.find((c) => c.id === targetClassId);
        const nextClassName = cls ? `${cls.payload?.name} ${cls.payload?.section || ''}`.trim() : '';
        const history = Array.isArray(student.payload?.academicHistory) ? student.payload.academicHistory : [];
        await updateSchoolRecord({
          schoolId: session.schoolId,
          subcollection: 'students',
          docId: student.id,
          payloadPatch: {
            classId: targetClassId,
            className: nextClassName,
            academicHistory: [
              ...history,
              { fromClass: student.payload?.className || '—', toClass: nextClassName, promotedAt: new Date().toISOString(), by: session.name },
            ],
          },
          authUser,
          auditAction: 'STUDENT_PROMOTED',
          actorName: session.name,
        });
        notify(`${student.payload?.name} promoted to ${nextClassName}.`);
      } else {
        await updateSchoolRecord({
          schoolId: session.schoolId,
          subcollection: 'students',
          docId: student.id,
          status: 'TRANSFERRED',
          payloadPatch: {
            transferNotes,
            transferredAt: new Date().toISOString(),
          },
          authUser,
          auditAction: 'STUDENT_TRANSFERRED',
          actorName: session.name,
        });
        notify(`${student.payload?.name} marked as transferred.`);
      }
      setPromoteModal(null);
      setTargetClassId('');
      setTransferNotes('');
      await load();
    } catch (err: any) {
      notify(err?.message || 'Unable to update student.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="erp-glass rounded-2xl p-4 sm:p-5">
        <DataTable
          data={visible}
          rowKey={(r) => r.id}
          searchPlaceholder="Search student name, admission no, guardian…"
          searchText={(r) =>
            `${r.payload?.name} ${r.payload?.admissionNo} ${r.payload?.rollNo} ${r.payload?.className} ${r.payload?.guardianName} ${r.payload?.guardianPhone}`
          }
          actions={
            <>
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="erp-input !w-auto !h-9 text-xs"
                aria-label="Filter by class"
              >
                <option value="">All Classes</option>
                {visibleClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.payload?.name} {c.payload?.section || ''}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-xs text-slate-300 px-2">
                <input
                  type="checkbox"
                  checked={showArchived}
                  onChange={(e) => setShowArchived(e.target.checked)}
                />
                Show Archived
              </label>
              <button
                type="button"
                onClick={() =>
                  downloadXlsx(
                    'students-export',
                    'Students',
                    ['Admission No', 'Roll No', 'Name', 'Class', 'Guardian', 'Phone', 'Email', 'Status'],
                    visible.map((s) => [
                      s.payload?.admissionNo,
                      s.payload?.rollNo,
                      s.payload?.name,
                      s.payload?.className,
                      s.payload?.guardianName,
                      s.payload?.guardianPhone,
                      s.payload?.guardianEmail,
                      s.status,
                    ]),
                  )
                }
                className="erp-btn-secondary text-xs"
              >
                <Download className="w-3.5 h-3.5" /> Export XLSX
              </button>
              <button type="button" onClick={openCreate} className="erp-btn-primary text-xs">
                <Plus className="w-4 h-4" /> Add Student
              </button>
            </>
          }
          columns={[
            {
              key: 'adm',
              header: 'Admission / Roll',
              sortValue: (r) => r.payload?.admissionNo || '',
              render: (r) => (
                <div>
                  <span className="font-mono text-xs text-cyan-300">{r.payload?.admissionNo}</span>
                  {r.payload?.rollNo && <p className="text-[11px] text-slate-400">Roll #{r.payload.rollNo}</p>}
                </div>
              ),
            },
            {
              key: 'name',
              header: 'Student',
              sortValue: (r) => r.payload?.name || '',
              render: (r) => {
                const atts: AttachmentItem[] = Array.isArray(r.payload?.attachments) ? r.payload.attachments : [];
                const photo = atts.find((a) => a.category === 'Passport Photo' || a.mimeType?.startsWith('image/'));
                return (
                  <div className="flex items-center gap-2.5">
                    {photo ? (
                      <img src={photo.dataUrl} alt={r.payload?.name} className="w-8 h-8 rounded-full object-cover border border-cyan-400/40 shrink-0" />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-[#102652] border border-[#284e84] flex items-center justify-center text-[10px] font-bold text-cyan-300 shrink-0">
                        {String(r.payload?.name || 'S').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div>
                      <b className="text-white">{r.payload?.name}</b>
                      <p className="text-[11px] text-slate-400">
                        {r.payload?.gender} · {r.payload?.dob || 'DOB N/A'}
                        {atts.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setGalleryTarget({ title: `${r.payload?.name} — Documents`, items: atts })}
                            className="ml-2 text-cyan-300 underline"
                          >
                            {atts.length} doc(s)
                          </button>
                        )}
                      </p>
                    </div>
                  </div>
                );
              },
            },
            {
              key: 'class',
              header: 'Class & Section',
              sortValue: (r) => r.payload?.className || '',
              render: (r) => r.payload?.className || 'Unassigned',
            },
            {
              key: 'guardian',
              header: 'Parent / Guardian',
              render: (r) => (
                <div>
                  <span>{r.payload?.guardianName || '—'}</span>
                  <p className="text-[11px] text-slate-400">{r.payload?.guardianPhone || r.payload?.guardianEmail || '—'}</p>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Status',
              render: (r) => <StatusBadge status={r.status || 'ACTIVE'} />,
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (r) => (
                <div className="flex flex-wrap gap-1.5 justify-end md:justify-start">
                  <button
                    type="button"
                    onClick={() => setProfileStudent(r)}
                    className="p-1.5 rounded-lg border border-[#2a528a] text-cyan-300 hover:bg-[#122b57]"
                    title="View full profile"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(r)}
                    className="p-1.5 rounded-lg border border-[#2a528a] text-sky-300 hover:bg-[#122b57]"
                    title="Edit student"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPromoteModal({ student: r, mode: 'promote' });
                      setTargetClassId('');
                    }}
                    className="p-1.5 rounded-lg border border-[#2a528a] text-emerald-300 hover:bg-[#122b57]"
                    title="Promote student"
                  >
                    <ArrowUpCircle className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPromoteModal({ student: r, mode: 'transfer' })}
                    className="p-1.5 rounded-lg border border-[#2a528a] text-amber-300 hover:bg-[#122b57]"
                    title="Transfer student"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAction({ student: r, type: 'archive' })}
                    className="p-1.5 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/20"
                    title="Archive student"
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </button>
                </div>
              ),
            },
          ]}
        />
      </div>

      {/* Add / Edit Student Modal */}
      <Modal
        open={formOpen}
        title={editing ? `Edit Student — ${editing.payload?.name}` : 'Enroll New Student'}
        subtitle="Student Registry"
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={saveStudent} className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <label className="text-xs text-slate-300 space-y-1">
            <span>Full Name *</span>
            <input className="erp-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Admission Number</span>
            <input className="erp-input" value={form.admissionNo} onChange={(e) => setForm({ ...form, admissionNo: e.target.value })} placeholder="Auto-generated if blank" />
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Class *</span>
            <select
              className="erp-input"
              value={form.classId}
              onChange={(e) => {
                const cid = e.target.value;
                const cls = classes.find((c) => c.id === cid);
                setForm({ ...form, classId: cid, section: cls?.payload?.section || form.section });
              }}
            >
              <option value="">Select Class</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.payload?.name} {c.payload?.section || ''}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Section &amp; Roll No</span>
            <div className="grid grid-cols-2 gap-2">
              <input className="erp-input" placeholder="Section (A/B)" value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} />
              <input className="erp-input" placeholder="Roll No" value={form.rollNo} onChange={(e) => setForm({ ...form, rollNo: e.target.value })} />
            </div>
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Gender</span>
            <select className="erp-input" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              <option>Male</option>
              <option>Female</option>
              <option>Other</option>
            </select>
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Date of Birth</span>
            <input type="date" className="erp-input" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} />
          </label>
          <label className="text-xs text-slate-300 space-y-1 sm:col-span-2">
            <span>Residential Address</span>
            <input className="erp-input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Guardian Name</span>
            <input className="erp-input" value={form.guardianName} onChange={(e) => setForm({ ...form, guardianName: e.target.value })} />
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Guardian Phone</span>
            <input className="erp-input" value={form.guardianPhone} onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })} />
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Guardian Portal Email</span>
            <input type="email" className="erp-input" value={form.guardianEmail} onChange={(e) => setForm({ ...form, guardianEmail: e.target.value })} placeholder="parent@example.com" />
          </label>
          {!editing && (
            <label className="text-xs text-slate-300 space-y-1">
              <span>Parent Portal Password (Optional)</span>
              <input type="password" minLength={6} className="erp-input" value={form.guardianPassword} onChange={(e) => setForm({ ...form, guardianPassword: e.target.value })} placeholder="Min 6 chars to enable parent login" />
            </label>
          )}
          <MultiAttachmentInput
            attachments={form.attachments}
            onChange={(attachments) => setForm({ ...form, attachments })}
            presetCategories={['Passport Photo', 'Birth Certificate', 'Transfer Certificate', 'ID Proof', 'Medical Record']}
            title="Student Photos & Admission Documents"
          />
          <CustomFieldInputs
            fields={customFields}
            entityType="student"
            values={form.custom}
            onChange={(custom) => setForm({ ...form, custom })}
          />
          <div className="col-span-full flex justify-end gap-3 pt-4 border-t border-[#1e3d70]">
            <button type="button" onClick={() => setFormOpen(false)} className="erp-btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="erp-btn-primary">
              {busy ? 'Saving…' : editing ? 'Update Student' : 'Save Student'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Student Profile Drawer / Modal */}
      <Modal
        open={Boolean(profileStudent)}
        title={profileStudent?.payload?.name || 'Student Profile'}
        subtitle={`${profileStudent?.payload?.admissionNo || ''} · ${profileStudent?.payload?.className || 'Unassigned'}`}
        onClose={() => setProfileStudent(null)}
        maxWidth="max-w-4xl"
      >
        {profileStudent && (() => {
          const stAtt = attendance.filter((a) => a.payload?.studentId === profileStudent.id);
          const stFees = fees.filter((f) => f.payload?.studentId === profileStudent.id);
          const stRes = results.filter((r) => r.payload?.studentId === profileStudent.id);
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="erp-glass rounded-xl p-3">
                  <span className="text-slate-400">Attendance Records</span>
                  <p className="text-lg font-bold text-white mt-1 tabular-nums">
                    {stAtt.filter((a) => a.payload?.status === 'present').length} / {stAtt.length} Present
                  </p>
                </div>
                <div className="erp-glass rounded-xl p-3">
                  <span className="text-slate-400">Fee Demands</span>
                  <p className="text-lg font-bold text-emerald-300 mt-1 tabular-nums">
                    Paid {formatMoney(stFees.reduce((s, f) => s + Number(f.payload?.paidAmount || 0), 0))}
                  </p>
                </div>
                <div className="erp-glass rounded-xl p-3">
                  <span className="text-slate-400">Exam Assessments</span>
                  <p className="text-lg font-bold text-cyan-300 mt-1 tabular-nums">{stRes.length} subjects graded</p>
                </div>
              </div>

              <div className="rounded-xl border border-[#1f3e70] bg-[#081530] p-4 text-xs space-y-1.5">
                <p><b className="text-slate-400">Guardian:</b> {profileStudent.payload?.guardianName || '—'} ({profileStudent.payload?.guardianPhone || '—'})</p>
                <p><b className="text-slate-400">Guardian Email:</b> {profileStudent.payload?.guardianEmail || '—'}</p>
                <p><b className="text-slate-400">Address:</b> {profileStudent.payload?.address || '—'}</p>
              </div>

              {stRes.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {exams.map((ex) => {
                    const exRes = stRes.filter((r) => r.payload?.examId === ex.id);
                    if (!exRes.length) return null;
                    return (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() =>
                          generateReportCardPdf({
                            schoolName: session.schoolName,
                            studentName: profileStudent.payload?.name,
                            admissionNo: profileStudent.payload?.admissionNo,
                            className: profileStudent.payload?.className,
                            examName: ex.payload?.name,
                            results: exRes.map((r) => r.payload),
                          })
                        }
                        className="erp-btn-primary text-xs"
                      >
                        <FileText className="w-3.5 h-3.5" /> Report Card PDF ({ex.payload?.name})
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex justify-between items-center gap-2">
                {Array.isArray(profileStudent.payload?.attachments) && profileStudent.payload.attachments.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setGalleryTarget({ title: `${profileStudent.payload?.name} — Uploaded Files`, items: profileStudent.payload.attachments })}
                    className="erp-btn-secondary text-xs"
                  >
                    <Eye className="w-3.5 h-3.5" /> View Photos &amp; Docs ({profileStudent.payload.attachments.length})
                  </button>
                ) : <span />}
                <button
                  type="button"
                  onClick={() => setConfirmAction({ student: profileStudent, type: 'delete' })}
                  className="px-3 py-2 rounded-xl border border-rose-500/40 text-rose-300 text-xs hover:bg-rose-500/20"
                >
                  Delete Permanently
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <AttachmentGalleryModal
        open={Boolean(galleryTarget)}
        title={galleryTarget?.title || 'Documents'}
        attachments={galleryTarget?.items || []}
        onClose={() => setGalleryTarget(null)}
      />

      {/* Promote / Transfer Modal */}
      <Modal
        open={Boolean(promoteModal)}
        title={promoteModal?.mode === 'promote' ? `Promote ${promoteModal.student.payload?.name}` : `Transfer ${promoteModal?.student.payload?.name}`}
        onClose={() => setPromoteModal(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={executePromoteOrTransfer} className="space-y-4">
          {promoteModal?.mode === 'promote' ? (
            <label className="block text-xs text-slate-300 space-y-1">
              <span>Select Target Class *</span>
              <select className="erp-input" required value={targetClassId} onChange={(e) => setTargetClassId(e.target.value)}>
                <option value="">Choose new class</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.payload?.name} {c.payload?.section || ''}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="block text-xs text-slate-300 space-y-1">
              <span>Transfer Reason / TC Number *</span>
              <input className="erp-input" required value={transferNotes} onChange={(e) => setTransferNotes(e.target.value)} placeholder="e.g. TC-2026-045 · Family relocation" />
            </label>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPromoteModal(null)} className="erp-btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="erp-btn-primary">
              {busy ? 'Saving…' : promoteModal?.mode === 'promote' ? 'Confirm Promotion' : 'Confirm Transfer'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmAction?.type === 'delete' ? 'Permanently Delete Student?' : 'Archive Student Record?'}
        message={
          confirmAction?.type === 'delete'
            ? `This removes ${confirmAction.student.payload?.name} permanently. Use Archive if you want to retain historical records.`
            : `Archive ${confirmAction?.student.payload?.name}? Archived students are hidden from active class rosters but retain history.`
        }
        confirmLabel={confirmAction?.type === 'delete' ? 'Delete Forever' : 'Archive Student'}
        danger
        busy={busy}
        onConfirm={executeArchiveOrDelete}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}

export function AdmissionsView({
  session,
  authUser,
  notify,
}: {
  session: PortalSession;
  authUser: User;
  notify: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [admissions, setAdmissions] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [classes, setClasses] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [customFields, setCustomFields] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [open, setOpen] = useState(false);
  const [galleryTarget, setGalleryTarget] = useState<{ title: string; items: AttachmentItem[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    applicantName: '',
    classId: '',
    section: '',
    gender: 'Male',
    dob: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: '',
    previousSchool: '',
    attachments: [] as AttachmentItem[],
    custom: {} as Record<string, any>,
  });

  async function load() {
    const [adm, cls, cf] = await Promise.all([
      listSchoolSubcollection(session.schoolId, 'admissions', authUser),
      listSchoolSubcollection(session.schoolId, 'classes', authUser),
      listSchoolSubcollection(session.schoolId, 'custom_fields', authUser),
    ]);
    setAdmissions(adm);
    setClasses(cls);
    setCustomFields(cf);
  }

  useEffect(() => {
    load();
  }, [session.schoolId]);

  async function submitApplication(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const cls = classes.find((c) => c.id === form.classId);
      const sec = (form.section || cls?.payload?.section || '').trim();
      await createSchoolRecord({
        schoolId: session.schoolId,
        subcollection: 'admissions',
        recordType: 'admission',
        status: 'APPLIED',
        payload: {
          ...form,
          section: sec,
          className: cls ? `${cls.payload?.name} ${sec}`.trim() : '',
        },
        authUser,
        auditAction: 'ADMISSION_APPLIED',
        actorName: session.name,
      });
      setOpen(false);
      setForm({ applicantName: '', classId: '', section: '', gender: 'Male', dob: '', guardianName: '', guardianPhone: '', guardianEmail: '', previousSchool: '', attachments: [], custom: {} });
      await load();
      notify('Admission application submitted.');
    } catch (err: any) {
      notify(err?.message || 'Unable to submit application.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function updateStage(adm: SchoolEntityDoc<any>, nextStatus: string) {
    setBusy(true);
    try {
      await updateSchoolRecord({
        schoolId: session.schoolId,
        subcollection: 'admissions',
        docId: adm.id,
        status: nextStatus,
        authUser,
        auditAction: `ADMISSION_${nextStatus}`,
        actorName: session.name,
      });
      if (nextStatus === 'ENROLLED') {
        await createSchoolRecord({
          schoolId: session.schoolId,
          subcollection: 'students',
          recordType: 'student',
          userEmail: adm.payload?.guardianEmail || null,
          payload: {
            name: adm.payload?.applicantName,
            admissionNo: `ADM-${Date.now().toString().slice(-5)}`,
            classId: adm.payload?.classId || '',
            section: adm.payload?.section || '',
            className: adm.payload?.className || '',
            gender: adm.payload?.gender || 'Male',
            dob: adm.payload?.dob || '',
            guardianName: adm.payload?.guardianName || '',
            guardianPhone: adm.payload?.guardianPhone || '',
            guardianEmail: adm.payload?.guardianEmail || '',
            attachments: Array.isArray(adm.payload?.attachments) ? adm.payload.attachments : [],
            custom: adm.payload?.custom || {},
          },
          authUser,
          auditAction: 'STUDENT_ENROLLED_FROM_ADMISSION',
          actorName: session.name,
        });
      }
      await load();
      notify(nextStatus === 'ENROLLED' ? 'Applicant enrolled as active student in class roster!' : `Application moved to ${nextStatus}.`);
    } catch (err: any) {
      notify(err?.message || 'Stage update failed.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="erp-glass rounded-2xl p-4 sm:p-5">
      <DataTable
        data={admissions}
        rowKey={(r) => r.id}
        searchPlaceholder="Search applicant or guardian…"
        actions={
          <button type="button" onClick={() => setOpen(true)} className="erp-btn-primary text-xs">
            <UserPlus className="w-4 h-4" /> New Admission Application
          </button>
        }
        columns={[
          { key: 'name', header: 'Applicant', render: (r) => <b>{r.payload?.applicantName}</b> },
          { key: 'cls', header: 'Target Class', render: (r) => r.payload?.className || '—' },
          {
            key: 'guard',
            header: 'Guardian',
            render: (r) => `${r.payload?.guardianName || '—'} · ${r.payload?.guardianPhone || ''}`,
          },
          {
            key: 'docs',
            header: 'Docs',
            render: (r) => {
              const atts: AttachmentItem[] = Array.isArray(r.payload?.attachments) ? r.payload.attachments : [];
              return atts.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setGalleryTarget({ title: `${r.payload?.applicantName} — Files`, items: atts })}
                  className="text-xs text-cyan-300 underline"
                >
                  {atts.length} file(s)
                </button>
              ) : (
                <span className="text-xs text-slate-500">—</span>
              );
            },
          },
          { key: 'status', header: 'Stage', render: (r) => <StatusBadge status={r.status || 'APPLIED'} /> },
          {
            key: 'actions',
            header: 'Workflow',
            render: (r) => (
              <div className="flex flex-wrap gap-1.5">
                {r.status === 'APPLIED' && (
                  <button type="button" disabled={busy} onClick={() => updateStage(r, 'UNDER_REVIEW')} className="erp-btn-secondary text-[11px] !py-1 !px-2.5">
                    Review
                  </button>
                )}
                {(r.status === 'APPLIED' || r.status === 'UNDER_REVIEW') && (
                  <>
                    <button type="button" disabled={busy} onClick={() => updateStage(r, 'APPROVED')} className="erp-btn-primary text-[11px] !py-1 !px-2.5">
                      Approve
                    </button>
                    <button type="button" disabled={busy} onClick={() => updateStage(r, 'REJECTED')} className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-300 text-[11px]">
                      Reject
                    </button>
                  </>
                )}
                {r.status === 'APPROVED' && (
                  <button type="button" disabled={busy} onClick={() => updateStage(r, 'ENROLLED')} className="erp-btn-primary text-[11px] !py-1 !px-2.5">
                    <Check className="w-3 h-3" /> Enroll Student
                  </button>
                )}
              </div>
            ),
          },
        ]}
      />

      <Modal open={open} title="New Admission Application" onClose={() => setOpen(false)}>
        <form onSubmit={submitApplication} className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <label className="text-xs text-slate-300 space-y-1">
            <span>Applicant Name *</span>
            <input className="erp-input" required value={form.applicantName} onChange={(e) => setForm({ ...form, applicantName: e.target.value })} />
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Class Applying For *</span>
            <select
              className="erp-input"
              required
              value={form.classId}
              onChange={(e) => {
                const cid = e.target.value;
                const cls = classes.find((c) => c.id === cid);
                setForm({ ...form, classId: cid, section: cls?.payload?.section || form.section });
              }}
            >
              <option value="">Select Class</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.payload?.name} {c.payload?.section || ''}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Section</span>
            <input className="erp-input" placeholder="e.g. A" value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} />
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Gender</span>
            <select className="erp-input" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              <option>Male</option>
              <option>Female</option>
              <option>Other</option>
            </select>
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Date of Birth</span>
            <input type="date" className="erp-input" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} />
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Previous School</span>
            <input className="erp-input" value={form.previousSchool} onChange={(e) => setForm({ ...form, previousSchool: e.target.value })} />
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Guardian Name *</span>
            <input className="erp-input" required value={form.guardianName} onChange={(e) => setForm({ ...form, guardianName: e.target.value })} />
          </label>
          <label className="text-xs text-slate-300 space-y-1">
            <span>Guardian Phone *</span>
            <input className="erp-input" required value={form.guardianPhone} onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })} />
          </label>
          <label className="text-xs text-slate-300 space-y-1 sm:col-span-2">
            <span>Guardian Email</span>
            <input type="email" className="erp-input" value={form.guardianEmail} onChange={(e) => setForm({ ...form, guardianEmail: e.target.value })} />
          </label>
          <MultiAttachmentInput
            attachments={form.attachments}
            onChange={(attachments) => setForm({ ...form, attachments })}
            presetCategories={['Passport Photo', 'Birth Certificate', 'Transfer Certificate', 'Previous Marksheet', 'ID Proof']}
            title="Applicant Photos & Documents"
          />
          <CustomFieldInputs fields={customFields} entityType="admission" values={form.custom} onChange={(custom) => setForm({ ...form, custom })} />
          <div className="col-span-full flex justify-end gap-2 pt-3 border-t border-[#1e3d70]">
            <button type="button" onClick={() => setOpen(false)} className="erp-btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="erp-btn-primary">
              Submit Application
            </button>
          </div>
        </form>
      </Modal>

      <AttachmentGalleryModal
        open={Boolean(galleryTarget)}
        title={galleryTarget?.title || 'Admission Documents'}
        attachments={galleryTarget?.items || []}
        onClose={() => setGalleryTarget(null)}
      />
    </div>
  );
}

export function AcademicsView({
  session,
  authUser,
  notify,
  initialSubTab = 'classes',
}: {
  session: PortalSession;
  authUser: User;
  notify: (msg: string, type?: 'success' | 'error') => void;
  initialSubTab?: 'classes' | 'subjects' | 'timetable' | 'exams' | 'homework';
}) {
  const [subTab, setSubTab] = useState<'classes' | 'subjects' | 'timetable' | 'exams' | 'homework'>(initialSubTab);
  const [classes, setClasses] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [subjects, setSubjects] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [staff, setStaff] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [students, setStudents] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [timetable, setTimetable] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [exams, setExams] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [results, setResults] = useState<Array<SchoolEntityDoc<any>>>([]);
  const [homework, setHomework] = useState<Array<SchoolEntityDoc<any>>>([]);

  // Forms
  const [clsForm, setClsForm] = useState({ name: '', section: 'A', roomNo: '', classTeacherId: '' });
  const [subForm, setSubForm] = useState({ name: '', code: '', classId: '' });
  const [ttForm, setTtForm] = useState({ classId: '', subjectId: '', teacherId: '', dayOfWeek: 'Monday', startTime: '09:00', endTime: '09:45' });
  const [exForm, setExForm] = useState({ name: '', classId: '', examDate: new Date().toISOString().slice(0, 10), maxMarks: '100' });
  const [hwForm, setHwForm] = useState({ title: '', classId: '', subjectName: '', dueDate: new Date().toISOString().slice(0, 10), description: '' });

  // Marks entry
  const [selectedExamId, setSelectedExamId] = useState('');
  const [selectedSubjectName, setSelectedSubjectName] = useState('');
  const [marksDraft, setMarksDraft] = useState<Record<string, { marks: string; remarks: string }>>({});
  const [busy, setBusy] = useState(false);

  async function load() {
    const [cl, su, sf, st, tt, ex, res, hw] = await Promise.all([
      listSchoolSubcollection(session.schoolId, 'classes', authUser),
      listSchoolSubcollection(session.schoolId, 'subjects', authUser),
      listSchoolSubcollection(session.schoolId, 'staff', authUser),
      listSchoolSubcollection(session.schoolId, 'students', authUser),
      listSchoolSubcollection(session.schoolId, 'timetable', authUser),
      listSchoolSubcollection(session.schoolId, 'exams', authUser),
      listSchoolSubcollection(session.schoolId, 'exam_results', authUser),
      listSchoolSubcollection(session.schoolId, 'homework', authUser),
    ]);
    setClasses(cl);
    setSubjects(su);
    setStaff(sf.filter((s) => s.status === 'ACTIVE'));
    setStudents(st.filter((s) => s.status === 'ACTIVE'));
    setTimetable(tt);
    setExams(ex);
    setResults(res);
    setHomework(hw);
  }

  useEffect(() => {
    load();
  }, [session.schoolId]);

  const activeExam = exams.find((e) => e.id === selectedExamId);
  const examRoster = useMemo(() => {
    if (!activeExam) return [];
    return activeExam.payload?.classId ? students.filter((s) => s.payload?.classId === activeExam.payload.classId) : students;
  }, [activeExam, students]);

  useEffect(() => {
    if (!activeExam || !selectedSubjectName) return;
    const next: Record<string, { marks: string; remarks: string }> = {};
    for (const st of examRoster) {
      const existing = results.find(
        (r) => r.payload?.examId === activeExam.id && r.payload?.studentId === st.id && r.payload?.subjectName === selectedSubjectName,
      );
      next[st.id] = {
        marks: existing ? String(existing.payload?.marksObtained ?? '') : '',
        remarks: existing?.payload?.remarks || '',
      };
    }
    setMarksDraft(next);
  }, [selectedExamId, selectedSubjectName, examRoster, results]);

  function computeGrade(marks: number, max: number) {
    const pct = max > 0 ? (marks / max) * 100 : 0;
    if (pct >= 90) return 'A+';
    if (pct >= 80) return 'A';
    if (pct >= 70) return 'B+';
    if (pct >= 60) return 'B';
    if (pct >= 50) return 'C';
    if (pct >= 35) return 'D';
    return 'F';
  }

  async function saveClass(e: React.FormEvent) {
    e.preventDefault();
    if (!clsForm.name.trim()) return;
    setBusy(true);
    try {
      const teacher = staff.find((s) => s.id === clsForm.classTeacherId);
      await createSchoolRecord({
        schoolId: session.schoolId,
        subcollection: 'classes',
        recordType: 'class',
        payload: { ...clsForm, classTeacherName: teacher?.payload?.name || '' },
        authUser,
        auditAction: 'CLASS_CREATED',
        actorName: session.name,
      });
      setClsForm({ name: '', section: 'A', roomNo: '', classTeacherId: '' });
      await load();
      notify('Class created.');
    } finally {
      setBusy(false);
    }
  }

  async function saveSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!subForm.name.trim()) return;
    setBusy(true);
    try {
      const cls = classes.find((c) => c.id === subForm.classId);
      await createSchoolRecord({
        schoolId: session.schoolId,
        subcollection: 'subjects',
        recordType: 'subject',
        payload: { ...subForm, className: cls ? `${cls.payload?.name} ${cls.payload?.section || ''}` : 'All' },
        authUser,
        auditAction: 'SUBJECT_CREATED',
        actorName: session.name,
      });
      setSubForm({ name: '', code: '', classId: '' });
      await load();
      notify('Subject added.');
    } finally {
      setBusy(false);
    }
  }

  async function saveTimetable(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const cls = classes.find((c) => c.id === ttForm.classId);
      const sub = subjects.find((s) => s.id === ttForm.subjectId);
      const tch = staff.find((t) => t.id === ttForm.teacherId);
      await createSchoolRecord({
        schoolId: session.schoolId,
        subcollection: 'timetable',
        recordType: 'timetable',
        userEmail: tch?.payload?.email || null,
        payload: {
          ...ttForm,
          className: cls ? `${cls.payload?.name} ${cls.payload?.section || ''}` : '—',
          subjectName: sub?.payload?.name || '—',
          teacherName: tch?.payload?.name || '—',
        },
        authUser,
        auditAction: 'TIMETABLE_SLOT_CREATED',
        actorName: session.name,
      });
      await load();
      notify('Timetable slot added.');
    } finally {
      setBusy(false);
    }
  }

  async function saveExam(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const cls = classes.find((c) => c.id === exForm.classId);
      await createSchoolRecord({
        schoolId: session.schoolId,
        subcollection: 'exams',
        recordType: 'exam',
        payload: {
          ...exForm,
          maxMarks: Number(exForm.maxMarks) || 100,
          className: cls ? `${cls.payload?.name} ${cls.payload?.section || ''}` : 'All Classes',
        },
        authUser,
        auditAction: 'EXAM_CREATED',
        actorName: session.name,
      });
      setExForm({ name: '', classId: '', examDate: new Date().toISOString().slice(0, 10), maxMarks: '100' });
      await load();
      notify('Exam scheduled.');
    } finally {
      setBusy(false);
    }
  }

  async function saveBulkMarks() {
    if (!activeExam || !selectedSubjectName) return;
    setBusy(true);
    try {
      const maxMarks = Number(activeExam.payload?.maxMarks || 100);
      for (const st of examRoster) {
        const entry = marksDraft[st.id];
        if (!entry || entry.marks === '') continue;
        const obtained = Number(entry.marks);
        const existing = results.find(
          (r) => r.payload?.examId === activeExam.id && r.payload?.studentId === st.id && r.payload?.subjectName === selectedSubjectName,
        );
        const payload = {
          examId: activeExam.id,
          examName: activeExam.payload?.name,
          studentId: st.id,
          studentName: st.payload?.name,
          classId: st.payload?.classId,
          subjectName: selectedSubjectName,
          marksObtained: obtained,
          maxMarks,
          grade: computeGrade(obtained, maxMarks),
          remarks: entry.remarks,
        };
        if (existing) {
          await updateSchoolRecord({
            schoolId: session.schoolId,
            subcollection: 'exam_results',
            docId: existing.id,
            fullPayload: payload,
            userEmail: st.payload?.guardianEmail || null,
            authUser,
            auditAction: 'MARKS_UPDATED',
            actorName: session.name,
          });
        } else {
          await createSchoolRecord({
            schoolId: session.schoolId,
            subcollection: 'exam_results',
            recordType: 'exam_result',
            userEmail: st.payload?.guardianEmail || null,
            payload,
            authUser,
            auditAction: 'MARKS_RECORDED',
            actorName: session.name,
          });
        }
      }
      await load();
      notify('Exam marks saved.');
    } finally {
      setBusy(false);
    }
  }

  async function saveHomework(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const cls = classes.find((c) => c.id === hwForm.classId);
      await createSchoolRecord({
        schoolId: session.schoolId,
        subcollection: 'homework',
        recordType: 'homework',
        payload: {
          ...hwForm,
          className: cls ? `${cls.payload?.name} ${cls.payload?.section || ''}` : 'All Classes',
          assignedBy: session.name,
        },
        authUser,
        auditAction: 'HOMEWORK_ASSIGNED',
        actorName: session.name,
      });
      setHwForm({ title: '', classId: '', subjectName: '', dueDate: new Date().toISOString().slice(0, 10), description: '' });
      await load();
      notify('Homework assigned.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {[
          ['classes', 'Classes & Sections', GraduationCap],
          ['subjects', 'Subjects', BookOpen],
          ['timetable', 'Timetable', CalendarClock],
          ['exams', 'Exams & Marks', FileText],
          ['homework', 'Homework', Edit3],
        ].map(([k, label, Icon]: any) => (
          <button
            key={k}
            type="button"
            onClick={() => setSubTab(k)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
              subTab === k
                ? 'bg-gradient-to-r from-[#0ba7ff] to-[#6f46f5] text-white'
                : 'border border-[#274d83] bg-[#081530] text-slate-300 hover:border-cyan-400'
            }`}
          >
            <Icon className="w-4 h-4" /> {label}
          </button>
        ))}
      </div>

      {subTab === 'classes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form onSubmit={saveClass} className="erp-glass rounded-2xl p-4 sm:p-5 lg:col-span-4 space-y-3 h-fit">
            <h3 className="text-base font-bold text-white">Create Class / Section</h3>
            <input className="erp-input" required placeholder="Class Name (e.g. Grade 10)" value={clsForm.name} onChange={(e) => setClsForm({ ...clsForm, name: e.target.value })} />
            <input className="erp-input" placeholder="Section (e.g. A)" value={clsForm.section} onChange={(e) => setClsForm({ ...clsForm, section: e.target.value })} />
            <input className="erp-input" placeholder="Room Number" value={clsForm.roomNo} onChange={(e) => setClsForm({ ...clsForm, roomNo: e.target.value })} />
            <select className="erp-input" value={clsForm.classTeacherId} onChange={(e) => setClsForm({ ...clsForm, classTeacherId: e.target.value })}>
              <option value="">Assign Class Teacher (Optional)</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.payload?.name} ({s.payload?.roleKey})
                </option>
              ))}
            </select>
            <button type="submit" disabled={busy} className="erp-btn-primary w-full">
              Add Class
            </button>
          </form>
          <div className="erp-glass rounded-2xl p-4 sm:p-5 lg:col-span-8">
            <DataTable
              data={classes}
              rowKey={(r) => r.id}
              columns={[
                { key: 'name', header: 'Class', render: (r) => <b>{r.payload?.name} {r.payload?.section}</b> },
                { key: 'room', header: 'Room', render: (r) => r.payload?.roomNo || '—' },
                { key: 'teacher', header: 'Class Teacher', render: (r) => r.payload?.classTeacherName || 'Unassigned' },
                {
                  key: 'count',
                  header: 'Students',
                  render: (r) => students.filter((s) => s.payload?.classId === r.id).length,
                },
              ]}
            />
          </div>
        </div>
      )}

      {subTab === 'subjects' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form onSubmit={saveSubject} className="erp-glass rounded-2xl p-4 sm:p-5 lg:col-span-4 space-y-3 h-fit">
            <h3 className="text-base font-bold text-white">Add Subject</h3>
            <input className="erp-input" required placeholder="Subject Name (e.g. Mathematics)" value={subForm.name} onChange={(e) => setSubForm({ ...subForm, name: e.target.value })} />
            <input className="erp-input" placeholder="Subject Code (e.g. MATH101)" value={subForm.code} onChange={(e) => setSubForm({ ...subForm, code: e.target.value })} />
            <select className="erp-input" value={subForm.classId} onChange={(e) => setSubForm({ ...subForm, classId: e.target.value })}>
              <option value="">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.payload?.name} {c.payload?.section}
                </option>
              ))}
            </select>
            <button type="submit" disabled={busy} className="erp-btn-primary w-full">
              Add Subject
            </button>
          </form>
          <div className="erp-glass rounded-2xl p-4 sm:p-5 lg:col-span-8">
            <DataTable
              data={subjects}
              rowKey={(r) => r.id}
              columns={[
                { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-cyan-300">{r.payload?.code || '—'}</span> },
                { key: 'name', header: 'Subject', render: (r) => <b>{r.payload?.name}</b> },
                { key: 'cls', header: 'Class', render: (r) => r.payload?.className || 'All' },
              ]}
            />
          </div>
        </div>
      )}

      {subTab === 'timetable' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form onSubmit={saveTimetable} className="erp-glass rounded-2xl p-4 sm:p-5 lg:col-span-4 space-y-3 h-fit">
            <h3 className="text-base font-bold text-white">Add Timetable Slot</h3>
            <select className="erp-input" required value={ttForm.classId} onChange={(e) => setTtForm({ ...ttForm, classId: e.target.value })}>
              <option value="">Select Class *</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.payload?.name} {c.payload?.section}</option>
              ))}
            </select>
            <select className="erp-input" required value={ttForm.subjectId} onChange={(e) => setTtForm({ ...ttForm, subjectId: e.target.value })}>
              <option value="">Select Subject *</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>{s.payload?.name}</option>
              ))}
            </select>
            <select className="erp-input" required value={ttForm.teacherId} onChange={(e) => setTtForm({ ...ttForm, teacherId: e.target.value })}>
              <option value="">Assign Teacher *</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>{s.payload?.name}</option>
              ))}
            </select>
            <select className="erp-input" value={ttForm.dayOfWeek} onChange={(e) => setTtForm({ ...ttForm, dayOfWeek: e.target.value })}>
              {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input type="time" className="erp-input" value={ttForm.startTime} onChange={(e) => setTtForm({ ...ttForm, startTime: e.target.value })} />
              <input type="time" className="erp-input" value={ttForm.endTime} onChange={(e) => setTtForm({ ...ttForm, endTime: e.target.value })} />
            </div>
            <button type="submit" disabled={busy} className="erp-btn-primary w-full">
              Save Slot
            </button>
          </form>
          <div className="erp-glass rounded-2xl p-4 sm:p-5 lg:col-span-8">
            <DataTable
              data={timetable}
              rowKey={(r) => r.id}
              columns={[
                { key: 'day', header: 'Day', render: (r) => <b>{r.payload?.dayOfWeek}</b> },
                { key: 'time', header: 'Time', render: (r) => `${r.payload?.startTime} – ${r.payload?.endTime}` },
                { key: 'cls', header: 'Class', render: (r) => r.payload?.className },
                { key: 'sub', header: 'Subject', render: (r) => r.payload?.subjectName },
                { key: 'tch', header: 'Teacher', render: (r) => r.payload?.teacherName },
              ]}
            />
          </div>
        </div>
      )}

      {subTab === 'exams' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <form onSubmit={saveExam} className="erp-glass rounded-2xl p-4 sm:p-5 lg:col-span-4 space-y-3 h-fit">
              <h3 className="text-base font-bold text-white">Schedule Exam</h3>
              <input className="erp-input" required placeholder="Exam Title (e.g. Mid-Term 2026)" value={exForm.name} onChange={(e) => setExForm({ ...exForm, name: e.target.value })} />
              <select className="erp-input" value={exForm.classId} onChange={(e) => setExForm({ ...exForm, classId: e.target.value })}>
                <option value="">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.payload?.name} {c.payload?.section}</option>
                ))}
              </select>
              <input type="date" className="erp-input" value={exForm.examDate} onChange={(e) => setExForm({ ...exForm, examDate: e.target.value })} />
              <input type="number" className="erp-input" placeholder="Max Marks" value={exForm.maxMarks} onChange={(e) => setExForm({ ...exForm, maxMarks: e.target.value })} />
              <button type="submit" disabled={busy} className="erp-btn-primary w-full">
                Create Exam
              </button>
            </form>

            <div className="erp-glass rounded-2xl p-4 sm:p-5 lg:col-span-8 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-white">Bulk Marks Entry</h3>
                <div className="flex flex-wrap gap-2">
                  <select className="erp-input !w-auto" value={selectedExamId} onChange={(e) => setSelectedExamId(e.target.value)}>
                    <option value="">Select Exam…</option>
                    {exams.map((ex) => (
                      <option key={ex.id} value={ex.id}>{ex.payload?.name} ({ex.payload?.className})</option>
                    ))}
                  </select>
                  <input
                    className="erp-input !w-44"
                    placeholder="Subject Name (e.g. Math)"
                    value={selectedSubjectName}
                    onChange={(e) => setSelectedSubjectName(e.target.value)}
                  />
                  <button type="button" disabled={busy || !selectedExamId || !selectedSubjectName} onClick={saveBulkMarks} className="erp-btn-primary">
                    Save Marks
                  </button>
                </div>
              </div>

              {selectedExamId && selectedSubjectName ? (
                <div className="space-y-2">
                  {examRoster.map((st) => (
                    <div key={st.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1f3e70] bg-[#081530] px-3 py-2.5">
                      <div>
                        <b className="text-sm text-white">{st.payload?.name}</b>
                        <p className="text-xs text-slate-400">{st.payload?.className} · Roll #{st.payload?.rollNo || '—'}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          max={activeExam?.payload?.maxMarks || 100}
                          min={0}
                          placeholder={`/${activeExam?.payload?.maxMarks || 100}`}
                          value={marksDraft[st.id]?.marks || ''}
                          onChange={(e) =>
                            setMarksDraft((p) => ({ ...p, [st.id]: { ...p[st.id], marks: e.target.value } }))
                          }
                          className="erp-input !w-24 text-center"
                        />
                        <input
                          placeholder="Remarks"
                          value={marksDraft[st.id]?.remarks || ''}
                          onChange={(e) =>
                            setMarksDraft((p) => ({ ...p, [st.id]: { ...p[st.id], remarks: e.target.value } }))
                          }
                          className="erp-input !w-36"
                        />
                      </div>
                    </div>
                  ))}
                  {!examRoster.length && <p className="text-xs text-slate-400">No students enrolled in this exam&apos;s class.</p>}
                </div>
              ) : (
                <p className="text-xs text-slate-400">Choose an exam and enter a subject name above to enter student marks.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'homework' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form onSubmit={saveHomework} className="erp-glass rounded-2xl p-4 sm:p-5 lg:col-span-4 space-y-3 h-fit">
            <h3 className="text-base font-bold text-white">Assign Homework</h3>
            <input className="erp-input" required placeholder="Homework Title" value={hwForm.title} onChange={(e) => setHwForm({ ...hwForm, title: e.target.value })} />
            <select className="erp-input" value={hwForm.classId} onChange={(e) => setHwForm({ ...hwForm, classId: e.target.value })}>
              <option value="">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.payload?.name} {c.payload?.section}</option>
              ))}
            </select>
            <input className="erp-input" required placeholder="Subject" value={hwForm.subjectName} onChange={(e) => setHwForm({ ...hwForm, subjectName: e.target.value })} />
            <input type="date" className="erp-input" value={hwForm.dueDate} onChange={(e) => setHwForm({ ...hwForm, dueDate: e.target.value })} />
            <textarea
              rows={3}
              className="w-full rounded-xl border border-[#284f86] bg-[#081530] p-3 text-sm text-white"
              placeholder="Assignment instructions…"
              value={hwForm.description}
              onChange={(e) => setHwForm({ ...hwForm, description: e.target.value })}
            />
            <button type="submit" disabled={busy} className="erp-btn-primary w-full">
              Publish Homework
            </button>
          </form>
          <div className="erp-glass rounded-2xl p-4 sm:p-5 lg:col-span-8">
            <DataTable
              data={homework}
              rowKey={(r) => r.id}
              columns={[
                { key: 'title', header: 'Assignment', render: (r) => <b>{r.payload?.title}</b> },
                { key: 'cls', header: 'Class', render: (r) => r.payload?.className },
                { key: 'sub', header: 'Subject', render: (r) => r.payload?.subjectName },
                { key: 'due', header: 'Due Date', render: (r) => r.payload?.dueDate },
                { key: 'by', header: 'Assigned By', render: (r) => r.payload?.assignedBy || '—' },
              ]}
            />
          </div>
        </div>
      )}
    </div>
  );
}
