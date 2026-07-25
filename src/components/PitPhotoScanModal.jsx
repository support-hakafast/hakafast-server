import React, { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext.jsx';
import { useDialog } from '../i18n/DialogContext.jsx';
import { apiFetch } from '../utils/apiClient.js';

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function PitPhotoScanModal({ trackSlug, linesData, darkMode = false, onClose, onApply }) {
  const { t } = useLanguage();
  const { showAlert } = useDialog();
  const fileRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [proposal, setProposal] = useState(null);
  const [selectedLanes, setSelectedLanes] = useState({});
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState(false);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOpen(false);
  };

  useEffect(() => () => stopCamera(), []);

  const openCamera = async () => {
    setProposal(null);
    setCameraError(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraOpen(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch {
      setCameraError(true);
    }
  };

  const scanDataUrl = async (dataUrl) => {
    setPreviewUrl(dataUrl);
    setScanning(true);
    try {
      const res = await apiFetch('/api/admin/pit-photo-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageDataUrl: dataUrl }),
      }, trackSlug);
      const data = await res.json();
      if (!data.success) {
        if (data.error === 'vision_not_configured') showAlert(t('admin_pit_scan_not_configured'));
        else if (data.error === 'vision_refused') showAlert(t('admin_pit_scan_refused'));
        else showAlert(t('admin_pit_scan_failed'));
        setScanning(false);
        return;
      }
      const lanes = data.result.lanes || [];
      setProposal({ lanes, unmatched: data.result.unmatched || [], notes: data.result.notes || '' });
      setSelectedLanes(Object.fromEntries(lanes.map((l) => [l.laneId, true])));
    } catch {
      showAlert(t('admin_pit_scan_failed'));
    }
    setScanning(false);
  };

  const pickPhoto = () => {
    stopCamera();
    fileRef.current?.click();
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProposal(null);
    let dataUrl;
    try {
      dataUrl = await readFileAsDataUrl(file);
    } catch {
      showAlert(t('admin_pit_scan_read_error'));
      return;
    }
    await scanDataUrl(dataUrl);
  };

  const captureFromCamera = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    stopCamera();
    await scanDataUrl(dataUrl);
  };

  const toggleLane = (laneId) => {
    setSelectedLanes((prev) => ({ ...prev, [laneId]: !prev[laneId] }));
  };

  const applyProposal = () => {
    if (!proposal) return;
    const updatedLines = { ...linesData };
    proposal.lanes.forEach((lane) => {
      if (!selectedLanes[lane.laneId]) return;
      if (!updatedLines[lane.laneId]) return;
      updatedLines[lane.laneId] = { ...updatedLines[lane.laneId], karts: lane.kartOrder };
    });
    onApply(updatedLines);
    onClose();
  };

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  const modalThemeClass = darkMode ? 'admin-modal-dark' : 'admin-modal-light';
  const cameraSupported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  return (
    <div className="admin-modal-overlay" onClick={handleClose}>
      <div className={`admin-modal admin-modal-wide admin-pit-scan-modal ${modalThemeClass}`} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="admin-modal-close" onClick={handleClose}>×</button>
        <h2>{t('admin_pit_scan_title')}</h2>
        <p className="level-hint">{t('admin_pit_scan_hint')}</p>

        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="pit-scan-file-input"
          onChange={handleFile}
          hidden
        />

        {!cameraOpen && (
          <div className="pit-scan-source-row">
            {cameraSupported && (
              <button type="button" className="btn-purple btn-full" onClick={openCamera} disabled={scanning}>
                {t('admin_pit_scan_open_camera')}
              </button>
            )}
            <button type="button" className="btn-muted btn-full" onClick={pickPhoto} disabled={scanning}>
              {scanning ? t('admin_pit_scan_scanning') : t('admin_pit_scan_choose_photo')}
            </button>
          </div>
        )}

        {cameraError && <p className="pit-scan-unmatched">{t('admin_pit_scan_camera_error')}</p>}

        {cameraOpen && (
          <div className="pit-scan-camera-wrap">
            <video ref={videoRef} className="pit-scan-camera-view" autoPlay playsInline muted />
            <div className="pit-scan-source-row">
              <button type="button" className="btn-finish-turquoise btn-full" onClick={captureFromCamera}>
                {t('admin_pit_scan_capture')}
              </button>
              <button type="button" className="btn-muted btn-full" onClick={stopCamera}>
                {t('admin_pit_scan_cancel_camera')}
              </button>
            </div>
          </div>
        )}

        {previewUrl && !cameraOpen && (
          <img src={previewUrl} alt="" className="pit-scan-preview" />
        )}

        {proposal && (
          <div className="pit-scan-results">
            {proposal.lanes.length === 0 ? (
              <p className="level-hint">{t('admin_pit_scan_no_karts')}</p>
            ) : proposal.lanes.map((lane) => {
              const current = linesData[lane.laneId]?.karts || [];
              const matches = JSON.stringify(current) === JSON.stringify(lane.kartOrder);
              return (
                <label key={lane.laneId} className={`pit-scan-lane-row${matches ? ' pit-scan-lane-match' : ' pit-scan-lane-diff'}`}>
                  <input
                    type="checkbox"
                    checked={!!selectedLanes[lane.laneId]}
                    onChange={() => toggleLane(lane.laneId)}
                    disabled={matches}
                  />
                  <span className="pit-scan-lane-name">{linesData[lane.laneId]?.name || lane.laneId}</span>
                  <span className="pit-scan-lane-current">{t('admin_pit_scan_current')}: {current.length ? current.join(', ') : '—'}</span>
                  <span className="pit-scan-lane-arrow">→</span>
                  <span className="pit-scan-lane-detected">{lane.kartOrder.length ? lane.kartOrder.join(', ') : '—'}</span>
                </label>
              );
            })}
            {proposal.unmatched.length > 0 && (
              <p className="pit-scan-unmatched">{t('admin_pit_scan_unmatched')}: {proposal.unmatched.join(', ')}</p>
            )}
            {proposal.notes && <p className="level-hint">{proposal.notes}</p>}
            <button type="button" className="btn-finish-turquoise btn-full" onClick={applyProposal}>
              {t('admin_pit_scan_apply')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
