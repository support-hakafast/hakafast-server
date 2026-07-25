import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import '../assets/PitScanApp.css';
import { useLanguage } from '../i18n/LanguageContext.jsx';
import LanguageSwitcher from './LanguageSwitcher.jsx';
import HakafastLogo from './HakafastLogo.jsx';
import { apiFetch } from '../utils/apiClient.js';

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function PitScanApp() {
  const { track } = useParams();
  const { t } = useLanguage();
  const trackSlug = track || 'kart-demo';

  const [checking, setChecking] = useState(true);
  const [pinSet, setPinSet] = useState(true);
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const [pitLines, setPitLines] = useState(null);
  const [loadingLines, setLoadingLines] = useState(false);

  const fileRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [proposal, setProposal] = useState(null);
  const [selectedLanes, setSelectedLanes] = useState({});
  const [applyMsg, setApplyMsg] = useState('');

  const checkStatus = useCallback(async () => {
    setChecking(true);
    try {
      const res = await apiFetch('/api/pit-scan/status', {}, trackSlug);
      const data = await res.json();
      setPinSet(Boolean(data.pinSet));
      setUnlocked(Boolean(data.unlocked));
    } catch {
      setPinSet(true);
    }
    setChecking(false);
  }, [trackSlug]);

  useEffect(() => { checkStatus(); }, [checkStatus]);

  const loadLines = useCallback(async () => {
    setLoadingLines(true);
    try {
      const res = await apiFetch('/api/pit-scan/pits', {}, trackSlug);
      const data = await res.json();
      if (data.success) setPitLines(data.pitLines);
    } catch { /* ignore */ }
    setLoadingLines(false);
  }, [trackSlug]);

  useEffect(() => {
    if (unlocked) loadLines();
  }, [unlocked, loadLines]);

  const submitPin = async () => {
    if (!pinInput.trim()) return;
    setUnlocking(true);
    setPinError('');
    try {
      const res = await apiFetch('/api/pit-scan/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput.trim() }),
      }, trackSlug);
      const data = await res.json();
      if (!data.success) {
        setPinError(data.error === 'rate_limited' ? t('pit_scan_rate_limited') : t('pit_scan_bad_pin'));
        setUnlocking(false);
        return;
      }
      setUnlocked(true);
      setPinInput('');
    } catch {
      setPinError(t('pit_scan_bad_pin'));
    }
    setUnlocking(false);
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCameraOpen(false);
  };

  useEffect(() => () => stopCamera(), []);

  const openCamera = async () => {
    setProposal(null);
    setApplyMsg('');
    setCameraError(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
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
    setApplyMsg('');
    try {
      const res = await apiFetch('/api/pit-scan/photo-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageDataUrl: dataUrl }),
      }, trackSlug);
      const data = await res.json();
      if (!data.success) {
        setApplyMsg(
          data.error === 'vision_not_configured' ? t('pit_scan_not_configured')
          : data.error === 'vision_refused' ? t('pit_scan_refused')
          : t('pit_scan_failed')
        );
        setScanning(false);
        return;
      }
      const lanes = data.result.lanes || [];
      setProposal({ lanes, unmatched: data.result.unmatched || [], notes: data.result.notes || '' });
      setSelectedLanes(Object.fromEntries(lanes.map((l) => [l.laneId, true])));
    } catch {
      setApplyMsg(t('pit_scan_failed'));
    }
    setScanning(false);
  };

  const pickPhoto = () => { stopCamera(); fileRef.current?.click(); };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProposal(null);
    let dataUrl;
    try {
      dataUrl = await readFileAsDataUrl(file);
    } catch {
      setApplyMsg(t('pit_scan_read_error'));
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

  const applyProposal = async () => {
    if (!proposal || !pitLines) return;
    const updatedLines = { ...pitLines };
    proposal.lanes.forEach((lane) => {
      if (!selectedLanes[lane.laneId]) return;
      if (!updatedLines[lane.laneId]) return;
      updatedLines[lane.laneId] = { ...updatedLines[lane.laneId], karts: lane.kartOrder };
    });
    try {
      const res = await apiFetch('/api/pit-scan/update-pits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newLines: updatedLines }),
      }, trackSlug);
      const data = await res.json();
      if (data.success) {
        setPitLines(updatedLines);
        setProposal(null);
        setPreviewUrl(null);
        setApplyMsg(t('pit_scan_applied'));
      } else {
        setApplyMsg(t('pit_scan_failed'));
      }
    } catch {
      setApplyMsg(t('pit_scan_failed'));
    }
  };

  const cameraSupported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  if (checking) {
    return <div className="pit-scan-app-page pit-scan-app-loading" />;
  }

  return (
    <div className="pit-scan-app-page">
      <header className="pit-scan-app-header">
        <HakafastLogo to={null} />
        <LanguageSwitcher />
      </header>

      {!unlocked ? (
        <div className="pit-scan-app-card pit-scan-app-gate">
          <h1>{t('pit_scan_app_title')}</h1>
          {!pinSet ? (
            <p className="pit-scan-app-hint">{t('pit_scan_pin_not_set')}</p>
          ) : (
            <>
              <p className="pit-scan-app-hint">{t('pit_scan_enter_pin')}</p>
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                autoFocus
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => { if (e.key === 'Enter') submitPin(); }}
                placeholder="* * * *"
                className="pit-scan-app-pin-input"
                dir="ltr"
              />
              {pinError && <p className="pit-scan-app-error">{pinError}</p>}
              <button type="button" className="pit-scan-app-btn-primary" onClick={submitPin} disabled={unlocking || !pinInput.trim()}>
                {unlocking ? t('pit_scan_checking') : t('pit_scan_unlock')}
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="pit-scan-app-card">
          <h1>{t('pit_scan_app_title')}</h1>

          {loadingLines || !pitLines ? (
            <p className="pit-scan-app-hint">{t('pit_scan_loading')}</p>
          ) : (
            <div className="pit-scan-app-lanes">
              {Object.entries(pitLines).map(([laneId, lane]) => (
                <div key={laneId} className="pit-scan-app-lane-chip">
                  <span className="pit-scan-app-lane-name">{lane.name || laneId}</span>
                  <span className="pit-scan-app-lane-karts">
                    {(lane.karts || []).length ? lane.karts.join(' , ') : t('pit_scan_lane_empty')}
                  </span>
                </div>
              ))}
            </div>
          )}

          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={handleFile}
          />

          {!cameraOpen && !proposal && (
            <div className="pit-scan-app-source-row">
              {cameraSupported && (
                <button type="button" className="pit-scan-app-btn-primary" onClick={openCamera} disabled={scanning}>
                  {t('pit_scan_open_camera')}
                </button>
              )}
              <button type="button" className="pit-scan-app-btn-secondary" onClick={pickPhoto} disabled={scanning}>
                {scanning ? t('pit_scan_scanning') : t('pit_scan_choose_photo')}
              </button>
            </div>
          )}

          {cameraError && <p className="pit-scan-app-error">{t('pit_scan_camera_error')}</p>}

          {cameraOpen && (
            <div className="pit-scan-app-camera-wrap">
              <video ref={videoRef} className="pit-scan-app-camera-view" autoPlay playsInline muted />
              <div className="pit-scan-app-source-row">
                <button type="button" className="pit-scan-app-btn-primary" onClick={captureFromCamera}>
                  {t('pit_scan_capture')}
                </button>
                <button type="button" className="pit-scan-app-btn-secondary" onClick={stopCamera}>
                  {t('pit_scan_cancel_camera')}
                </button>
              </div>
            </div>
          )}

          {previewUrl && !cameraOpen && !proposal && (
            <img src={previewUrl} alt="" className="pit-scan-app-preview" />
          )}

          {proposal && (
            <div className="pit-scan-app-results">
              {proposal.lanes.length === 0 ? (
                <p className="pit-scan-app-hint">{t('pit_scan_no_karts')}</p>
              ) : proposal.lanes.map((lane) => {
                const current = pitLines?.[lane.laneId]?.karts || [];
                const matches = JSON.stringify(current) === JSON.stringify(lane.kartOrder);
                return (
                  <label key={lane.laneId} className={`pit-scan-app-lane-row${matches ? ' is-match' : ' is-diff'}`}>
                    <input
                      type="checkbox"
                      checked={!!selectedLanes[lane.laneId]}
                      onChange={() => toggleLane(lane.laneId)}
                      disabled={matches}
                    />
                    <span className="pit-scan-app-lane-name">{pitLines?.[lane.laneId]?.name || lane.laneId}</span>
                    <span className="pit-scan-app-lane-diff-vals">
                      {current.length ? current.join(' , ') : '—'} <span aria-hidden="true">&#8592;</span> {lane.kartOrder.length ? lane.kartOrder.join(' , ') : '—'}
                    </span>
                  </label>
                );
              })}
              {proposal.unmatched.length > 0 && (
                <p className="pit-scan-app-unmatched">{t('pit_scan_unmatched')}: {proposal.unmatched.join(', ')}</p>
              )}
              <div className="pit-scan-app-source-row">
                <button type="button" className="pit-scan-app-btn-primary" onClick={applyProposal}>
                  {t('pit_scan_apply')}
                </button>
                <button type="button" className="pit-scan-app-btn-secondary" onClick={() => { setProposal(null); setPreviewUrl(null); }}>
                  {t('pit_scan_discard')}
                </button>
              </div>
            </div>
          )}

          {applyMsg && <p className="pit-scan-app-status">{applyMsg}</p>}
        </div>
      )}
    </div>
  );
}
