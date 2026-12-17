(() => {
  const loginBox = document.getElementById('loginBox');
  const controlsBox = document.getElementById('controlsBox');
  const connStatus = document.getElementById('connStatus');
  const btnConnect = document.getElementById('btnConnect');
  const btnShare = document.getElementById('btnShare');
  const btnStop = document.getElementById('btnStop');
  const btnDisconnect = document.getElementById('btnDisconnect');
  const drawPad = document.getElementById('drawPad');
  const padCtx = drawPad.getContext('2d');
  const secHdmiControl = document.getElementById('secHdmiControl');
  const secHdmiEdid = document.getElementById('secHdmiEdid');
  const lblHdmiState = document.getElementById('lblHdmiState');
  const lblHdmiEdid = document.getElementById('lblHdmiEdid');
  const btnHdmiAudio = document.getElementById('btnHdmiAudio');
  const btnHdmiInit = document.getElementById('btnHdmiInit');
  const secDualDisplay = document.getElementById('secDualDisplay');
  const lblDualDisplay = document.getElementById('lblDualDisplay');
  const btnDualSwap = document.getElementById('btnDualSwap');
  let latestHdmi = null;
  let latestDual = null;

  let ws = null;
  let pc = null;
  let localStream = null;
  let inkColor = '#38bdf8';
  let drawing = false;
  let lastPt = null;

  function resizePad() {
    drawPad.width = drawPad.clientWidth || 460;
    drawPad.height = drawPad.clientHeight || 220;
  }
  window.addEventListener('resize', resizePad);

  let approved = false;
  let attempt = null;
  const form = loginBox;
  const captureAvailable = () => !!navigator.mediaDevices?.getDisplayMedia;
  const status = (message, tone = '') => {
    connStatus.textContent = message;
    connStatus.dataset.tone = tone;
  };

  function ready() {
    btnShare.disabled = !approved || !captureAvailable();
    btnShare.hidden = approved && !captureAvailable();
    if (!approved) status('Waiting for approval. Ask the room host to approve you.', 'waiting');
    else if (!captureAvailable()) status('Use this device to annotate. To share a screen, join from a supported laptop browser.');
    else status('Ready to share. Choose a tab, window, or screen.');
  }

  form.onsubmit = (event) => {
    event.preventDefault();
    if (ws) return;
    const name = document.getElementById('nameInput').value.trim() || 'Guest';
    const pin = document.getElementById('pinInput').value.trim();
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${proto}//${location.host}/ws?role=client&name=${encodeURIComponent(name)}&pin=${encodeURIComponent(pin)}`);
    ws = socket;
    btnConnect.disabled = true;
    status('Joining room…');
    let joinError = '';
    const joinTimeout = setTimeout(() => {
      joinError = 'Couldn’t reach the room. Check the room network and try again.';
      socket.close();
    }, 10000);
    socket.onmessage = async (ev) => {
      if (ws !== socket) return;
      const msg = JSON.parse(ev.data);
      if (msg.type === 'kicked') {
        joinError = 'The host removed you from the room. Ask the host before rejoining.';
        socket.close();
        return;
      }
      if (msg.type === 'error') {
        if (attempt) {
          failShare(msg.message);
        } else {
          joinError = msg.message === 'Invalid Screen Key' ? 'That screen key is incorrect. Check the TV and try again.' : msg.message;
          status(joinError, 'error');
        }
        return;
      }
      if (msg.type === 'welcome') {
        clearTimeout(joinTimeout);
        approved = msg.approved === true;
        loginBox.style.display = 'none';
        controlsBox.style.display = 'flex';
        document.querySelector('.join-wrap').classList.add('connected');
        ready();
        setTimeout(resizePad, 50);
      } else if (msg.type === 'approved') {
        approved = true;
        ready();
      } else if (msg.type === 'state') {
        document.getElementById('joinRoom').textContent = msg.config.roomName;
        const hasHdmi = !msg.settingsLocked && !!(msg.capabilities && msg.capabilities.hdmiIn && msg.hdmi && msg.hdmi.available);
        latestHdmi = hasHdmi ? msg.hdmi : null;
        if (secHdmiControl) secHdmiControl.style.display = hasHdmi ? 'flex' : 'none';
        if (secHdmiEdid) secHdmiEdid.style.display = hasHdmi ? 'flex' : 'none';
        if (hasHdmi) {
          if (lblHdmiState) {
            lblHdmiState.textContent = msg.hdmi.locked
              ? `HDMI-IN Control (${msg.hdmi.width}x${msg.hdmi.height}, mode: ${msg.hdmi.mode})`
              : `HDMI-IN Control (No signal, mode: ${msg.hdmi.mode})`;
          }
          if (lblHdmiEdid) {
            const tvRes = (msg.hdmi.displayWidth > 0 && msg.hdmi.displayHeight > 0)
              ? `, TV ${msg.hdmi.displayWidth}x${msg.hdmi.displayHeight}`
              : '';
            const modeTag = msg.hdmi.edidMode || msg.hdmi.edid || 'auto';
            lblHdmiEdid.textContent = `HDMI-IN Resolution (${modeTag} -> ${msg.hdmi.edid || '1080p60-audio'}${tvRes})`;
          }
          if (btnHdmiAudio) btnHdmiAudio.textContent = msg.hdmi.audioMuted ? 'Unmute Audio' : 'Mute Audio';
          document.querySelectorAll('[data-hdmi-mode]').forEach(b => {
            b.style.borderColor = (b.getAttribute('data-hdmi-mode') === msg.hdmi.mode) ? 'var(--accent)' : '';
          });
          const activeEdidMode = msg.hdmi.edidMode || msg.hdmi.edid || 'auto';
          document.querySelectorAll('[data-edid]').forEach(b => {
            b.style.borderColor = (b.getAttribute('data-edid') === activeEdidMode) ? 'var(--accent)' : '';
          });
        }
        const hasDual = !msg.settingsLocked && !!(msg.capabilities && msg.capabilities.dualDisplay && msg.dualDisplay && msg.dualDisplay.available);
        latestDual = hasDual ? msg.dualDisplay : null;
        if (secDualDisplay) secDualDisplay.style.display = hasDual ? 'flex' : 'none';
        if (hasDual) {
          if (lblDualDisplay) {
            const pRes = `${msg.dualDisplay.primaryWidth}x${msg.dualDisplay.primaryHeight}`;
            const sRes = `${msg.dualDisplay.secondaryWidth}x${msg.dualDisplay.secondaryHeight}`;
            const sw = msg.dualDisplay.swap ? ' · Swapped' : '';
            lblDualDisplay.textContent = `Dual Display (${msg.dualDisplay.mode}, ${pRes} + ${sRes}${sw})`;
          }
          document.querySelectorAll('[data-dual-mode]').forEach(b => {
            b.style.borderColor = (b.getAttribute('data-dual-mode') === msg.dualDisplay.mode) ? 'var(--accent)' : '';
          });
          if (btnDualSwap) {
            btnDualSwap.style.borderColor = msg.dualDisplay.swap ? 'var(--accent)' : '';
          }
        }
      } else if (attempt && msg.shareId === attempt.id) {
        const current = attempt;
        try {
          if (msg.type === 'answer' && pc) {
            current.remoteReady = pc.setRemoteDescription(msg.sdp);
            await current.remoteReady;
          } else if (msg.type === 'ice' && pc && msg.candidate) {
            const connection = pc;
            await current.remoteReady;
            if (attempt === current) await connection.addIceCandidate(msg.candidate);
          } else if (msg.type === 'first_frame' && current.offered) {
            clearTimeout(current.timer);
            status('On TV', 'live');
          }
        } catch (_) {
          if (attempt === current && msg.type === 'answer') failShare('The TV couldn’t connect. Try sharing again.');
        }
      }
      if (msg.type === 'force_stop' && attempt) {
        stopShare();
        status('The host stopped your share. You can share again.');
      }
    };
    socket.onclose = () => {
      clearTimeout(joinTimeout);
      if (ws !== socket) return;
      ws = null;
      stopShare();
      approved = false;
      document.querySelector('.join-wrap').classList.remove('connected');
      loginBox.style.display = 'flex';
      controlsBox.style.display = 'none';
      btnConnect.disabled = false;
      status(joinError || 'Disconnected. Check the room network and join again.', joinError ? 'error' : '');
    };
  };

  btnShare.onclick = async () => {
    if (!approved || !captureAvailable() || attempt || ws?.readyState !== WebSocket.OPEN) return;
    const current = { id: crypto.randomUUID(), offered: false, timer: null, candidates: [] };
    attempt = current;
    btnShare.style.display = 'none';
    btnStop.style.display = 'inline-block';
    btnStop.textContent = 'Cancel share';
    status('Choose what to share in your browser.');
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
      if (attempt !== current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      localStream = stream;
      const connection = new RTCPeerConnection({ iceServers: [] });
      pc = connection;
      stream.getTracks().forEach(track => connection.addTrack(track, stream));
      stream.getVideoTracks()[0].onended = () => {
        if (attempt === current) {
          stopShare();
          status('Sharing stopped. You can share again.');
        }
      };
      connection.onicecandidate = ({ candidate }) => {
        if (!candidate || attempt !== current || ws?.readyState !== WebSocket.OPEN) return;
        const message = { type: 'ice', shareId: current.id, candidate };
        if (current.offered) ws.send(JSON.stringify(message));
        else current.candidates.push(message);
      };
      connection.onconnectionstatechange = () => {
        if (attempt === current && ['failed', 'disconnected', 'closed'].includes(connection.connectionState)) {
          failShare('The connection to the TV was interrupted. Try sharing again.');
        }
      };
      await connection.setLocalDescription(await connection.createOffer());
      if (attempt !== current) return;
      ws.send(JSON.stringify({ type: 'offer', shareId: current.id, sdp: connection.localDescription }));
      current.offered = true;
      current.candidates.forEach(message => ws.send(JSON.stringify(message)));
      current.candidates.length = 0;
      btnStop.textContent = 'Stop sharing';
      status('Connecting to the TV…', 'waiting');
      current.timer = setTimeout(() => {
        if (attempt === current) failShare('Your share didn’t reach the TV. Check the room display, then try again.');
      }, 15000);
    } catch (error) {
      if (attempt !== current) return;
      failShare(error.name === 'NotAllowedError'
        ? 'Screen sharing was canceled or blocked. Choose a source or allow capture and try again.'
        : 'Couldn’t start screen sharing. Check your browser permissions and try again.');
    }
  };

  function stopShare() {
    const current = attempt;
    attempt = null;
    clearTimeout(current?.timer);
    localStream?.getTracks().forEach(track => track.stop());
    localStream = null;
    pc?.close();
    pc = null;
    if (current?.offered && ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'stop_share', shareId: current.id }));
    }
    btnShare.textContent = 'Share screen';
    btnShare.style.display = '';
    btnStop.style.display = 'none';
  }

  function failShare(message) {
    stopShare();
    btnShare.textContent = 'Try again';
    status(message, 'error');
    btnShare.focus();
  }

  btnStop.onclick = () => {
    stopShare();
    ready();
    btnShare.focus();
  };
  btnDisconnect.onclick = () => {
    stopShare();
    ws?.close();
  };

  // Touchless annotation pad
  function normPt(ev) {
    const r = drawPad.getBoundingClientRect();
    const x = (ev.clientX - r.left) / r.width;
    const y = (ev.clientY - r.top) / r.height;
    return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
  }
  drawPad.addEventListener('pointerdown', (ev) => {
    drawing = true;
    drawPad.setPointerCapture(ev.pointerId);
    lastPt = normPt(ev);
  });
  drawPad.addEventListener('pointermove', (ev) => {
    if (!drawing || !lastPt) return;
    const pt = normPt(ev);
    padCtx.strokeStyle = inkColor;
    padCtx.lineWidth = 3;
    padCtx.lineCap = 'round';
    padCtx.beginPath();
    padCtx.moveTo(lastPt.x * drawPad.width, lastPt.y * drawPad.height);
    padCtx.lineTo(pt.x * drawPad.width, pt.y * drawPad.height);
    padCtx.stroke();
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'annotate', x0: lastPt.x, y0: lastPt.y, x1: pt.x, y1: pt.y, color: inkColor, width: 5 }));
    }
    lastPt = pt;
  });
  drawPad.addEventListener('pointerup', () => { drawing = false; lastPt = null; });

  document.querySelectorAll('[data-color]').forEach(b => {
    b.onclick = () => { inkColor = b.getAttribute('data-color'); };
  });
  document.getElementById('btnClearInk').onclick = () => {
    padCtx.clearRect(0, 0, drawPad.width, drawPad.height);
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'annotate_clear' }));
  };

  document.querySelectorAll('[data-hdmi-mode]').forEach(b => {
    b.onclick = () => {
      fetch('/api/hdmi/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: b.getAttribute('data-hdmi-mode') })
      });
    };
  });

  if (btnHdmiAudio) {
    btnHdmiAudio.onclick = () => {
      const nextMuted = !(latestHdmi && latestHdmi.audioMuted);
      fetch('/api/hdmi/audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ muted: nextMuted })
      });
    };
  }

  if (btnHdmiInit) {
    btnHdmiInit.onclick = () => {
      fetch('/api/hdmi/init', { method: 'POST' });
    };
  }

  document.querySelectorAll('[data-edid]').forEach(b => {
    b.onclick = () => {
      fetch('/api/hdmi/edid', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile: b.getAttribute('data-edid') })
      });
    };
  });

  document.querySelectorAll('[data-dual-mode]').forEach(b => {
    b.onclick = () => {
      fetch('/api/display/dual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: b.getAttribute('data-dual-mode') })
      });
    };
  });

  if (btnDualSwap) {
    btnDualSwap.onclick = () => {
      const nextSwap = !(latestDual && latestDual.swap);
      fetch('/api/display/dual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ swap: nextSwap })
      });
    };
  }

  const qs = new URLSearchParams(location.search);
  const qName = (qs.get('name') || '').trim();
  const qPin = (qs.get('pin') || '').trim();
  if (qName) {
    document.getElementById('nameInput').value = qName;
  }
  if (qPin) {
    document.getElementById('pinInput').value = qPin;
    try { history.replaceState(null, '', location.pathname); } catch (_) {}
    form.requestSubmit();
  }
})();
