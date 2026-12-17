(() => {
  const idleView = document.getElementById('idleView');
  const stageView = document.getElementById('stageView');
  const tileGrid = document.getElementById('tileGrid');
  const dockBar = document.getElementById('dockBar');
  const signageView = document.getElementById('signageView');
  const signageFrame = document.getElementById('signageFrame');
  const signagePill = document.getElementById('signagePill');
  const annotCanvas = document.getElementById('annotateCanvas');
  const annotCtx = annotCanvas.getContext('2d');
  const modPanel = document.getElementById('modPanel');
  const modUserList = document.getElementById('modUserList');
  const toastBanner = document.getElementById('toastBanner');
  const connectedPill = document.getElementById('connectedPill');
  const connectedText = document.getElementById('connectedText');

  let ws = null;
  let state = null;
  const peers = new Map();
  const knownClients = new Map();
  let clientsSeeded = false;
  let toastTimer = null;
  let hdmiTile = null;
  let lastQrKey = '';
  let hdmiDocked = false;
  let hdmiMutedByDock = false;
  let lastHdmiShowSeq = -1;
  const isPodDisplay = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
  const backgroundDialog = document.getElementById('backgroundDialog');
  const backgroundForm = document.getElementById('backgroundForm');
  const backgroundStatus = document.getElementById('backgroundStatus');
  const idleBackground = document.getElementById('idleBackground');
  let backgroundURL = '';
  const roomActions = {};
  function requestRoomControl(action) {
    if (isPodDisplay) location.href = '/room-control/' + action;
  }
  window.openRoomControl = action => roomActions[action]?.();
  const isDisplay2 = new URLSearchParams(location.search).get('display') === '2';
  let lastActiveTs = Date.now();
  const CHROME_HIDE_MS = 3000;
  let chromeTimer = null;
  const btnFullscreen = document.getElementById('btnFullscreen');

  function clearChromeTimer() {
    if (chromeTimer) {
      clearTimeout(chromeTimer);
      chromeTimer = null;
    }
  }

  function scheduleChromeHide() {
    clearChromeTimer();
    if (!stageView.classList.contains('active') || modPanel.style.display === 'flex') return;
    chromeTimer = setTimeout(() => {
      if (stageView.classList.contains('active') && modPanel.style.display !== 'flex') {
        stageView.classList.add('chrome-hidden');
      }
    }, CHROME_HIDE_MS);
  }

  function showStageChrome() {
    if (!stageView.classList.contains('active')) return;
    stageView.classList.remove('chrome-hidden');
    scheduleChromeHide();
  }

  function toggleFullscreen() {
    const fn = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    if (fn && typeof fn.catch === 'function') fn.catch(() => {});
  }

  function syncFullscreenBtn() {
    if (btnFullscreen) {
      btnFullscreen.textContent = document.fullscreenElement ? 'Exit Fullscreen' : 'Fullscreen';
    }
  }

  function showToast(text, dotClass) {
    if (!toastBanner) return;
    toastBanner.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = 'dot ' + (dotClass || 'green');
    const span = document.createElement('span');
    span.textContent = text;
    toastBanner.appendChild(dot);
    toastBanner.appendChild(span);
    toastBanner.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastBanner.classList.remove('show');
    }, 4000);
  }

  function updateConnectedClients(clients) {
    const list = clients || [];
    const cur = new Map();
    for (const c of list) {
      cur.set(c.id, c.name || 'Guest');
    }
    if (clientsSeeded) {
      for (const [id, name] of cur.entries()) {
        if (!knownClients.has(id)) {
          showToast(`${name} connected`, 'green');
        }
      }
      for (const [id, prevName] of knownClients.entries()) {
        if (!cur.has(id)) {
          showToast(`${prevName} disconnected`, 'amber');
        }
      }
    }
    knownClients.clear();
    for (const [id, name] of cur.entries()) knownClients.set(id, name);
    clientsSeeded = true;

    if (connectedPill && connectedText) {
      if (list.length > 0) {
        connectedText.textContent = 'Connected: ' + list.map(c => c.name || 'Guest').join(', ');
        connectedPill.style.display = 'inline-flex';
      } else {
        connectedPill.style.display = 'none';
      }
    }
  }

  function resizeAnnot() {
    annotCanvas.width = window.innerWidth;
    annotCanvas.height = window.innerHeight;
  }
  window.addEventListener('resize', resizeAnnot);
  resizeAnnot();

  function updateClock() {
    const now = new Date();
    document.getElementById('clockText').textContent =
      now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ' · ' +
      now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  }
  setInterval(updateClock, 1000);
  updateClock();

  function restoreHdmiView() {
    hdmiDocked = false;
    if (state && state.hdmi && state.hdmi.mode === 'hidden') {
      fetch('/api/hdmi/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'auto' })
      });
    }
    if (hdmiMutedByDock) {
      hdmiMutedByDock = false;
      fetch('/api/hdmi/audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ muted: false })
      });
    }
    syncLayout();
  }

  function ensureHdmiTile() {
    if (hdmiTile) return hdmiTile;
    const div = document.createElement('div');
    div.className = 'tile hdmi';
    div.innerHTML = `
      <img id="hdmiImg" src="/stream/hdmi.mjpg?t=${Date.now()}" alt="HDMI-IN Live">
      <div class="tile-badge"><span class="dot green"></span><span id="hdmiBadgeText">HDMI-IN · 1080p</span></div>
      <div class="tile-actions">
        <button class="icon-btn" id="btnMuteHdmiTile">Audio</button>
        <button class="icon-btn" id="btnDockHdmi">Dock</button>
      </div>
    `;
    div.querySelector('#btnMuteHdmiTile').onclick = () => {
      hdmiMutedByDock = false;
      const nextMuted = !(state && state.hdmi && state.hdmi.audioMuted);
      fetch('/api/hdmi/audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ muted: nextMuted })
      });
    };
    div.querySelector('#btnDockHdmi').onclick = () => {
      hdmiDocked = true;
      if (state && state.hdmi && !state.hdmi.audioMuted) {
        hdmiMutedByDock = true;
        fetch('/api/hdmi/audio', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ muted: true })
        });
      }
      syncLayout();
    };
    hdmiTile = div;
    return div;
  }

  function removeHdmiTile() {
    if (!hdmiTile) return;
    const img = hdmiTile.querySelector('img');
    if (img) img.src = '';
    hdmiTile.remove();
    hdmiTile = null;
  }

  function syncDisplayRole() {
    const tabletopMode = state.dualDisplay?.available && state.dualDisplay.mode === 'welcome';
    const tabletop = tabletopMode && isDisplay2;
    const tvStandby = tabletopMode && !isDisplay2;
    document.body.classList.toggle('tabletop', tabletop);
    document.body.classList.toggle('tabletop-tv', tvStandby);
    document.getElementById('welcomeInstructions').hidden = tvStandby;
    document.getElementById('tvStandby').hidden = !tvStandby;
    document.getElementById('btnIdleMod').hidden = !isPodDisplay || tvStandby || (isDisplay2 && !tabletop);
    document.getElementById('btnBackgrounds').hidden = !isPodDisplay || tvStandby || (isDisplay2 && !tabletop);
    document.getElementById('btnTabletopClear').hidden = !isPodDisplay || !tabletop;
    document.getElementById('btnIdleSettings').hidden = tvStandby;
    if (tabletop) signageView.classList.remove('active');

    const image = (isDisplay2 ? state.config.tabletopBackgroundUrl : state.config.tvBackgroundUrl) || '';
    document.body.classList.toggle('scenic', ['/alpine-air.webp', '/coastal-calm.webp', '/lunar-quiet.webp'].includes(image));
    document.body.classList.toggle('coastal', image === '/coastal-calm.webp');
    if (image !== backgroundURL) {
      backgroundURL = image;
      idleBackground.hidden = true;
      if (image) idleBackground.src = image;
      else idleBackground.removeAttribute('src');
    }
  }

  function syncLayout() {
    if (!state) return;
    const hasWireless = !isDisplay2 && Array.from(peers.values()).some(p => !p.docked);
    const hdmiAvail = !!(state.capabilities && state.capabilities.hdmiIn && state.hdmi && state.hdmi.available);
    const hdmiLocked = hdmiAvail && state.hdmi.locked && state.hdmi.mode !== 'hidden';
    if (!hdmiLocked && hdmiDocked) hdmiDocked = false;
    const dualMode = state.dualDisplay?.available ? state.dualDisplay.mode : 'mirror';
    const hdmiPinned = state.hdmi && (state.hdmi.mode === 'pinned' || state.hdmi.mode === 'persistent');
    let showHdmi = false;
    if (isDisplay2) {
      showHdmi = hdmiLocked && !hdmiDocked && dualMode === 'hdmi2';
    } else if (dualMode === 'hdmi2') {
      showHdmi = false;
    } else {
      showHdmi = hdmiLocked && !hdmiDocked && (hdmiPinned || !hasWireless);
    }

    if (showHdmi) {
      const t = ensureHdmiTile();
      if (!t.parentNode) tileGrid.prepend(t);
      const badge = t.querySelector('#hdmiBadgeText');
      if (badge) {
        const fps = state.hdmi.fps > 0 ? ` · ${state.hdmi.fps.toFixed(0)} fps` : '';
        const aud = state.hdmi.audioPresent ? (state.hdmi.audioMuted ? ' · MUTED' : ' · AUDIO') : '';
        badge.textContent = `HDMI-IN · ${state.hdmi.width}x${state.hdmi.height}${fps}${aud}`;
      }
      const muteTileBtn = t.querySelector('#btnMuteHdmiTile');
      if (muteTileBtn) {
        muteTileBtn.style.display = state.hdmi.audioPresent ? 'inline-block' : 'none';
        muteTileBtn.textContent = state.hdmi.audioMuted ? 'Unmute' : 'Mute';
      }
    } else {
      removeHdmiTile();
    }

    dockBar.innerHTML = '';
    let dockCount = 0;
    if (hdmiLocked && hdmiDocked) {
      dockCount++;
      const chip = document.createElement('button');
      chip.className = 'dock-chip';
      chip.textContent = 'Restore HDMI-IN';
      chip.onclick = () => restoreHdmiView();
      dockBar.appendChild(chip);
    }
    for (const [, p] of peers.entries()) {
      if (p.docked) {
        dockCount++;
        const chip = document.createElement('button');
        chip.className = 'dock-chip';
        chip.textContent = `Restore ${p.name}`;
        chip.onclick = () => {
          p.docked = false;
          tileGrid.appendChild(p.tile);
          syncLayout();
        };
        dockBar.appendChild(chip);
      }
    }
    dockBar.style.display = dockCount > 0 ? 'flex' : 'none';

    if (tileGrid.children.length > 0) {
      const wasActive = stageView.classList.contains('active');
      lastActiveTs = Date.now();
      idleView.classList.add('hidden');
      stageView.classList.add('active');
      stageView.classList.toggle('single-tile', tileGrid.children.length === 1);
      signageView.classList.remove('active');
      if (!wasActive) showStageChrome();
    } else {
      clearChromeTimer();
      stageView.classList.remove('chrome-hidden', 'single-tile');
      idleView.classList.remove('hidden');
      stageView.classList.remove('active');
    }
  }

  function renderCalendar(events) {
    const el = document.getElementById('calendarList');
    const hasEvents = !!events?.length;
    const showPanel = hasEvents || !!state?.capabilities?.hdmiIn;
    document.getElementById('schedulePanel').hidden = !showPanel;
    idleView.classList.toggle('with-sidebar', showPanel);
    document.querySelector('#schedulePanel h2').hidden = !hasEvents;
    if (!hasEvents) {
      el.replaceChildren();
      return;
    }
    el.innerHTML = events.map(ev => `
      <div class="sched-item ${ev.current ? 'now' : ''}">
        <div class="sched-time">${ev.current ? 'NOW · ' : ''}${ev.start} – ${ev.end}</div>
        <div class="sched-title">${ev.title}</div>
      </div>`).join('');
  }

  function renderModPanel() {
    if (!state) return;
    document.getElementById('btnModToggle').textContent = state.config.moderationEnabled ? 'Moderation: ON' : 'Moderation: Off';
    document.getElementById('btnLockToggle').textContent = state.config.locked ? 'Room: Locked' : 'Room: Open';
    const clients = state.clients || [];
    if (clients.length === 0) {
      modUserList.innerHTML = '<div style="color:var(--muted);font-size:13px">No wireless users connected.</div>';
      return;
    }
    modUserList.innerHTML = '';
    for (const c of clients) {
      const row = document.createElement('div');
      row.className = 'sched-item';
      row.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
          <div>
            <div class="moderator-name" style="font-weight:700;font-size:14px"></div>
            <div style="font-size:12px;color:var(--muted)">${c.approved ? (c.sharing ? 'Sharing' : 'Connected') : 'Waiting Approval'}</div>
          </div>
          <div class="row">
            ${!c.approved ? '<button class="icon-btn btn-ok" style="border-color:var(--emerald)">Approve</button>' : ''}
            <button class="icon-btn btn-kick" style="border-color:var(--coral)">Remove</button>
          </div>
        </div>`;
      row.querySelector('.moderator-name').textContent = c.name;
      const ok = row.querySelector('.btn-ok');
      if (ok) ok.onclick = () => ws.send(JSON.stringify({ type: 'moderate', action: 'approve', target: c.id }));
      row.querySelector('.btn-kick').onclick = () => ws.send(JSON.stringify({ type: 'moderate', action: 'kick', target: c.id }));
      modUserList.appendChild(row);
    }
  }

  setInterval(() => {
    if (!state?.config.signageUrl || state.config.signageIdleSec <= 0 || document.body.classList.contains('tabletop')) {
      signageView.classList.remove('active');
      return;
    }
    const idleSec = (Date.now() - lastActiveTs) / 1000;
    if (tileGrid.children.length === 0 && idleSec >= state.config.signageIdleSec) {
      if (signageFrame.src !== state.config.signageUrl) signageFrame.src = state.config.signageUrl;
      signageView.classList.add('active');
    } else {
      signageView.classList.remove('active');
    }
  }, 1500);

  async function handleOffer(msg) {
    const peerId = msg.from;
    const peerName = msg.fromName || 'Guest';
    closePeer(peerId);

    const pc = new RTCPeerConnection({ iceServers: [] });
    const tile = document.createElement('div');
    tile.className = 'tile';
    tile.innerHTML = `
      <video autoplay muted playsinline></video>
      <div class="tile-badge"><span class="dot blue"></span><span></span></div>
      <div class="tile-actions">
        <button class="icon-btn btn-mute">Mute</button>
        <button class="icon-btn btn-dock">Dock</button>
      </div>
    `;
    tile.querySelector('.tile-badge span:last-child').textContent = peerName;
    const video = tile.querySelector('video');
    const muteBtn = tile.querySelector('.btn-mute');
    tile.ondblclick = () => toggleFullscreen();
    let playAttempted = false;

    function syncMuteBtn() {
      muteBtn.textContent = video.muted ? 'Unmute' : 'Mute';
    }

    function startVideo() {
      if (!video.srcObject) return;
      video.muted = false;
      const p = video.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          syncMuteBtn();
        }).catch(() => {
          video.muted = true;
          syncMuteBtn();
          video.play().catch(() => {});
        });
      } else {
        syncMuteBtn();
      }
    }

    muteBtn.onclick = () => {
      video.muted = !video.muted;
      syncMuteBtn();
      video.play().catch(() => {});
    };
    video.onloadedmetadata = () => {
      if (!playAttempted) {
        playAttempted = true;
        startVideo();
      }
    };
    tile.querySelector('.btn-dock').onclick = () => {
      const p = peers.get(peerId);
      if (p) { p.docked = true; tile.remove(); syncLayout(); }
    };
    pc.ontrack = (ev) => {
      const stream = (ev.streams && ev.streams[0]) ? ev.streams[0] : new MediaStream([ev.track]);
      if (video.srcObject !== stream) {
        video.srcObject = stream;
        playAttempted = true;
        startVideo();
      }
    };
    const socket = ws;
    const send = (type, payload = {}) => {
      if (peers.get(peerId)?.pc !== pc || socket.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify({ type, to: peerId, shareId: msg.shareId, ...payload }));
    };
    let answered = false;
    const outgoingICE = [];
    const incomingICE = [];
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return;
      if (answered) send('ice', { candidate });
      else outgoingICE.push(candidate);
    };
    if (typeof video.requestVideoFrameCallback === 'function') {
      const confirmFrame = () => {
        if (peers.get(peerId)?.pc !== pc) return;
        if (stageView.classList.contains('active') && tile.isConnected && !document.hidden) {
          send('first_frame');
        } else {
          video.requestVideoFrameCallback(confirmFrame);
        }
      };
      video.requestVideoFrameCallback(confirmFrame);
    }
    pc.onconnectionstatechange = () => {
      if (peers.get(peerId)?.pc === pc && ['failed', 'closed', 'disconnected'].includes(pc.connectionState)) {
        closePeer(peerId);
      }
    };

    peers.set(peerId, { pc, tile, name: peerName, docked: false, shareId: msg.shareId, incomingICE });
    tileGrid.appendChild(tile);
    syncLayout();

    try {
      await pc.setRemoteDescription(msg.sdp);
      for (const candidate of incomingICE.splice(0)) {
        try { await pc.addIceCandidate(candidate); } catch (_) {}
      }
      await pc.setLocalDescription(await pc.createAnswer());
      send('answer', { sdp: pc.localDescription });
      answered = true;
      outgoingICE.forEach(candidate => send('ice', { candidate }));
      outgoingICE.length = 0;
    } catch (_) {
      if (peers.get(peerId)?.pc === pc) closePeer(peerId);
    }
  }

  function closePeer(peerId) {
    const p = peers.get(peerId);
    if (!p) return;
    try { p.pc.close(); } catch (_) {}
    p.tile.remove();
    peers.delete(peerId);
    syncLayout();
  }

  function drawStroke(msg) {
    const w = annotCanvas.width, h = annotCanvas.height;
    annotCtx.strokeStyle = msg.color || '#38bdf8';
    annotCtx.lineWidth = msg.width || 4;
    annotCtx.lineCap = 'round';
    annotCtx.beginPath();
    annotCtx.moveTo(msg.x0 * w, msg.y0 * h);
    annotCtx.lineTo(msg.x1 * w, msg.y1 * h);
    annotCtx.stroke();
  }

  document.getElementById('btnIdleMod').onclick = () => requestRoomControl('moderator');
  roomActions.moderator = () => {
    modPanel.style.display = modPanel.style.display === 'flex' ? 'none' : 'flex';
  };

  function connect() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const role = isDisplay2 ? 'display2' : 'display';
    ws = new WebSocket(`${proto}//${location.host}/ws?role=${role}`);
    ws.onmessage = async (ev) => {
      const msg = JSON.parse(ev.data);
      switch (msg.type) {
        case 'state':
          state = msg;
          syncDisplayRole();
          document.getElementById('roomName').textContent = msg.config.roomName;
          document.getElementById('stageRoom').textContent = msg.config.roomName;
          document.getElementById('pinCode').textContent = msg.pin;
          document.getElementById('stagePin').textContent = `PIN: ${msg.pin}`;
          document.getElementById('joinUrl').textContent = msg.joinUrl;
          const qrKey = `${msg.lanIP}|${msg.pin}`;
          if (qrKey !== lastQrKey) {
            lastQrKey = qrKey;
            const qrImg = document.getElementById('qrImg');
            if (qrImg) {
              qrImg.src = `/api/qr.svg?pin=${encodeURIComponent(msg.pin)}&ip=${encodeURIComponent(msg.lanIP)}`;
            }
          }
          if (document.body.classList.contains('tabletop-tv')) {
            signagePill.textContent = 'Join from the tabletop screen';
          } else {
            signagePill.textContent = `Share anytime · ${msg.joinUrl} · PIN ${msg.pin}`;
          }
          renderCalendar(msg.calendar);
          renderModPanel();
          const pending = (msg.clients || []).filter(client => !client.approved).length;
          const idleModerator = document.getElementById('btnIdleMod');
          const moderatorLabel = pending ? `Moderator · ${pending} pending` : 'Moderator';
          idleModerator.querySelector('.control-label').textContent = moderatorLabel;
          document.getElementById('btnToggleMod').textContent = moderatorLabel;
          updateConnectedClients(msg.clients);

          const pillHdmi = document.getElementById('pillHdmi');
          const hdmiCard = document.getElementById('hdmiCard');
          const dot = document.getElementById('hdmiDot');
          const txt = document.getElementById('hdmiPillText');
          const card = document.getElementById('hdmiCardText');
          const btnAudio = document.getElementById('btnToggleHdmiAudio');
          const btnShowIdle = document.getElementById('btnShowHdmiIdle');
          const hasHdmiCap = !!(msg.capabilities && msg.capabilities.hdmiIn && msg.hdmi && msg.hdmi.available);
          if (hasHdmiCap && typeof msg.hdmi.showSeq === 'number') {
            if (lastHdmiShowSeq >= 0 && msg.hdmi.showSeq !== lastHdmiShowSeq) {
              hdmiDocked = false;
              if (hdmiMutedByDock) {
                hdmiMutedByDock = false;
                fetch('/api/hdmi/audio', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ muted: false })
                });
              }
            }
            lastHdmiShowSeq = msg.hdmi.showSeq;
          }
          if (pillHdmi) pillHdmi.style.display = hasHdmiCap ? '' : 'none';
          if (hdmiCard) hdmiCard.style.display = hasHdmiCap ? '' : 'none';
          if (hasHdmiCap && msg.hdmi.locked) {
            dot.className = 'dot green';
            txt.textContent = `HDMI-IN ${msg.hdmi.width}x${msg.hdmi.height}`;
            const fpsTxt = msg.hdmi.fps > 0 ? ` · ${msg.hdmi.fps.toFixed(0)} fps` : '';
            const audTxt = msg.hdmi.audioPresent ? (msg.hdmi.audioMuted ? ' · Muted' : ` · ${msg.hdmi.audioRate} Hz`) : ' · Video Only';
            const retTxt = (hdmiDocked || msg.hdmi.mode === 'hidden') ? ' · Click to show' : '';
            card.textContent = `Locked ${msg.hdmi.width}x${msg.hdmi.height}${fpsTxt}${audTxt}${retTxt}`;
            if (btnShowIdle) {
              btnShowIdle.style.display = isDisplay2 ? 'none' : 'inline-block';
              btnShowIdle.textContent = `Show HDMI-IN (${msg.hdmi.width}x${msg.hdmi.height})`;
              btnShowIdle.onclick = () => restoreHdmiView();
            }
            if (hdmiCard) {
              hdmiCard.style.cursor = 'pointer';
              hdmiCard.style.borderColor = 'var(--emerald)';
              hdmiCard.onclick = () => restoreHdmiView();
            }
            if (pillHdmi) {
              pillHdmi.style.cursor = 'pointer';
              pillHdmi.onclick = () => restoreHdmiView();
            }
            if (btnAudio) {
              btnAudio.style.display = msg.hdmi.audioPresent ? 'inline-block' : 'none';
              btnAudio.textContent = msg.hdmi.audioMuted ? 'Audio: Muted' : 'Audio: Unmuted';
            }
          } else {
            dot.className = 'dot amber';
            txt.textContent = 'HDMI-IN Ready';
            card.textContent = 'Plug source into front HDMI-IN';
            if (btnShowIdle) btnShowIdle.style.display = 'none';
            if (hdmiCard) {
              hdmiCard.style.cursor = '';
              hdmiCard.style.borderColor = '';
              hdmiCard.onclick = null;
            }
            if (pillHdmi) {
              pillHdmi.style.cursor = '';
              pillHdmi.onclick = null;
            }
            if (btnAudio) btnAudio.style.display = 'none';
          }
          syncLayout();
          break;
        case 'offer': await handleOffer(msg); break;
        case 'ice': {
          const p = peers.get(msg.from);
          if (!p || p.shareId !== msg.shareId || !msg.candidate) break;
          if (!p.pc.remoteDescription) p.incomingICE.push(msg.candidate);
          else { try { await p.pc.addIceCandidate(msg.candidate); } catch (_) {} }
          break;
        }
        case 'stop_share':
          if (peers.get(msg.from)?.shareId === msg.shareId) closePeer(msg.from);
          break;
        case 'peer_left': closePeer(msg.id); break;
        case 'annotate': drawStroke(msg); break;
        case 'annotate_clear': annotCtx.clearRect(0, 0, annotCanvas.width, annotCanvas.height); break;
      }
    };
    ws.onclose = () => {
      for (const peerId of peers.keys()) closePeer(peerId);
      setTimeout(connect, 1500);
    };
  }

  document.getElementById('btnToggleMod').onclick = () => requestRoomControl('moderator');
  document.getElementById('btnCloseMod').onclick = () => {
    modPanel.style.display = 'none';
    scheduleChromeHide();
  };
  document.getElementById('btnModToggle').onclick = () => ws && ws.send(JSON.stringify({ type: 'moderate', action: 'moderation' }));
  document.getElementById('btnLockToggle').onclick = () => ws && ws.send(JSON.stringify({ type: 'moderate', action: 'lock' }));
  document.getElementById('btnClearAnnot').onclick = () => {
    annotCtx.clearRect(0, 0, annotCanvas.width, annotCanvas.height);
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'annotate_clear' }));
  };
  const btnToggleHdmiAudio = document.getElementById('btnToggleHdmiAudio');
  if (btnToggleHdmiAudio) {
    btnToggleHdmiAudio.onclick = () => {
      const nextMuted = !(state && state.hdmi && state.hdmi.audioMuted);
      fetch('/api/hdmi/audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ muted: nextMuted })
      });
      showStageChrome();
    };
  }
  if (btnFullscreen) btnFullscreen.onclick = () => toggleFullscreen();
  idleBackground.referrerPolicy = 'no-referrer';
  idleBackground.onload = () => { idleBackground.hidden = false; };
  idleBackground.onerror = () => { idleBackground.hidden = true; };

  const wallpaperPreview = document.getElementById('wallpaperPreview');
  const wallpapers = [
    ['', 'OpenPod default'],
    ['/alpine-air.webp', 'Alpine Air'],
    ['/coastal-calm.webp', 'Coastal Calm'],
    ['/lunar-quiet.webp', 'Lunar Quiet'],
    ['custom', 'Custom image URL']
  ];
  function showWallpaperPreview(side) {
    const input = backgroundForm.elements[side];
    const preset = backgroundForm.elements[side + 'Preset'].value;
    input.hidden = preset !== 'custom';
    input.disabled = input.hidden;
    const image = preset === 'custom' ? input.value : preset;
    wallpaperPreview.hidden = !image;
    if (image) wallpaperPreview.src = image;
    else wallpaperPreview.removeAttribute('src');
  }
  wallpaperPreview.referrerPolicy = 'no-referrer';
  wallpaperPreview.onerror = () => { wallpaperPreview.hidden = true; };
  for (const side of ['tv', 'tabletop']) {
    const selector = backgroundForm.elements[side + 'Preset'];
    for (const [value, label] of wallpapers) selector.add(new Option(label, value));
    selector.onchange = () => showWallpaperPreview(side);
    backgroundForm.elements[side].onchange = () => showWallpaperPreview(side);
  }
  document.getElementById('btnBackgrounds').onclick = () => requestRoomControl('backgrounds');
  roomActions.backgrounds = () => {
    if (!state) return;
    for (const side of ['tv', 'tabletop']) {
      const image = state.config[side + 'BackgroundUrl'] || '';
      const known = wallpapers.some(([value]) => value === image);
      backgroundForm.elements[side + 'Preset'].value = known ? image : 'custom';
      backgroundForm.elements[side].value = known ? '' : image;
      showWallpaperPreview(side);
    }
    showWallpaperPreview(isDisplay2 ? 'tabletop' : 'tv');
    backgroundStatus.textContent = '';
    backgroundDialog.showModal();
  };
  document.getElementById('btnCloseBackgrounds').onclick = () => backgroundDialog.close();
  backgroundForm.onsubmit = async event => {
    event.preventDefault();
    const submit = backgroundForm.querySelector('[type="submit"]');
    submit.disabled = true;
    backgroundStatus.textContent = 'Saving backgrounds...';
    try {
      const selectedImage = side => {
        const preset = backgroundForm.elements[side + 'Preset'].value;
        return preset === 'custom' ? backgroundForm.elements[side].value : preset;
      };
      const response = await fetch('/api/display/backgrounds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tv: selectedImage('tv'), tabletop: selectedImage('tabletop') })
      });
      backgroundStatus.textContent = response.ok
        ? 'Backgrounds saved.'
        : 'Could not save backgrounds. Check that both links use HTTP or HTTPS and try again.';
    } catch (_) {
      backgroundStatus.textContent = 'Could not reach OpenPod. Try again.';
    } finally {
      submit.disabled = false;
    }
  };
  const clearStageDialog = document.getElementById('clearStageDialog');
  document.getElementById('btnTabletopClear').onclick = () => requestRoomControl('clear');
  roomActions.clear = () => {
    clearStageDialog.returnValue = '';
    clearStageDialog.showModal();
  };
  clearStageDialog.onclose = () => {
    if (clearStageDialog.returnValue === 'clear') fetch('/api/clear', { method: 'POST' });
  };

  const btnNativeSettings = document.getElementById('btnNativeSettings');
  const btnIdleSettings = document.getElementById('btnIdleSettings');
  if (window.OpenPodNative && typeof window.OpenPodNative.openSettings === 'function') {
    if (btnNativeSettings) {
      btnNativeSettings.style.display = 'inline-block';
      btnNativeSettings.onclick = () => window.OpenPodNative.openSettings();
    }
    if (btnIdleSettings) {
      btnIdleSettings.style.display = '';
      btnIdleSettings.onclick = () => window.OpenPodNative.openSettings();
    }
  }
  if (isPodDisplay && isDisplay2 && !window.OpenPodNative) {
    btnIdleSettings.style.display = '';
    btnIdleSettings.onclick = () => requestRoomControl('settings');
  }
  document.addEventListener('fullscreenchange', syncFullscreenBtn);
  ['mousemove', 'pointerdown', 'touchstart', 'keydown'].forEach(evName => {
    window.addEventListener(evName, () => showStageChrome(), { passive: true });
  });
  document.getElementById('btnClearAll').onclick = () => requestRoomControl('stage-clear');
  roomActions['stage-clear'] = () => {
    fetch('/api/clear');
    hdmiDocked = true;
    if (state && state.hdmi && state.hdmi.locked && !state.hdmi.audioMuted) {
      hdmiMutedByDock = true;
      fetch('/api/hdmi/audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ muted: true })
      });
    }
    syncLayout();
  };

  connect();
})();
