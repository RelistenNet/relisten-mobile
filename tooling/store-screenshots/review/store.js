/* global shots, devices, archivePrefix, galleryVersion */

function download(name, data) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' })
  );
  link.download = 'relisten-' + name + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  return link.download;
}

function field(parent, title, value, save, rows = 1) {
  const label = document.createElement('label');
  label.textContent = title;
  const input = document.createElement('textarea');
  input.rows = rows;
  input.value = value;
  input.addEventListener('input', () => save(input.value));
  label.append(input);
  parent.append(label);
  return label;
}

function enableZoom($, art) {
  const zoom = $('#zoom');
  const stage = $('#zoomStage');
  const proof = stage.querySelector('img');
  function zoomTo(detail, x = 0.5, y = 0.5) {
    stage.classList.toggle('detail', detail);
    $('#zoomSize').textContent = detail ? 'Fit' : 'Zoom in';
    $('.zoomTools span').textContent = detail ? 'Scroll to inspect' : 'Tap a detail to zoom';
    if (detail) {
      stage.scrollLeft = x * proof.clientWidth - stage.clientWidth / 2;
      stage.scrollTop = y * proof.clientHeight - stage.clientHeight / 2;
    }
  }
  function enlarge() {
    proof.src = art.src.startsWith('blob:') ? art.src : $('#full').href;
    proof.alt = art.alt;
    zoomTo(false);
    zoom.showModal();
  }
  proof.onclick = (event) => {
    const frame = proof.getBoundingClientRect();
    zoomTo(
      !stage.classList.contains('detail'),
      (event.clientX - frame.left) / frame.width,
      (event.clientY - frame.top) / frame.height
    );
  };
  $('#zoomSize').onclick = () => zoomTo(!stage.classList.contains('detail'));
  $('#zoomClose').onclick = () => zoom.close();
  stage.onclick = (event) => {
    if (event.target === stage) zoom.close();
  };
  art.onclick = enlarge;
  $('#miniPreview').onclick = enlarge;
  art.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      enlarge();
    }
  };
}

function storeGallery() {
  const $ = (selector) => document.querySelector(selector);
  const planKey = 'relisten-store-plan';
  const earlierKey = planKey + '-earlier';
  const original = JSON.stringify(shots);
  const draft = JSON.parse(localStorage.getItem(planKey) || 'null');
  const plan = draft?.original === original ? draft.plan : structuredClone(shots);
  const replaced = draft && draft.original !== original ? draft.plan : null;
  const earlier = replaced || JSON.parse(localStorage.getItem(earlierKey) || 'null');
  if (earlier) {
    $('#legacyPlan').hidden = false;
    $('#legacyPlan').onclick = () => download('earlier-shots', earlier);
  }
  let platform = 'ios';
  let slot = plan[0].id;
  let timer;
  let preview;
  const previews = new Map();
  let headlineVersion = 0;
  function forget(v, os = platform) {
    const key = os + '-' + v.id;
    if (previews.has(key)) URL.revokeObjectURL(previews.get(key).url);
    previews.delete(key);
  }
  const art = $('#artwork');
  const status = $('#previewState');
  const device = () => devices[platform];
  const sequence = () =>
    plan
      .filter((s) => platform in s.position)
      .sort((a, b) => a.position[platform] - b.position[platform]);
  const offered = (variant) => !variant.platforms || variant.platforms.includes(platform);
  const version = (group) =>
    group.variants.find((v) => v.id === (group.chosen[platform] || group.id));
  const store = $('#store');

  let saved = true;
  let planFile;
  function updatePending() {
    if (!saved) {
      $('#pending').textContent =
        'This browser couldn’t save your edits. Save the plan before you leave.';
      return;
    }
    const editedArt = sequence().some((group) => {
      const shot = version(group);
      return changedHeadline(shot) || changedPlacement(shot);
    });
    $('#pending').textContent =
      JSON.stringify(plan) !== original
        ? 'Edits are saved in this browser.' +
          (editedArt ? ' Select a starred shot to preview the new artwork.' : '')
        : '';
  }
  function save() {
    planFile = undefined;
    showCommands();
    const data = JSON.stringify(plan);
    try {
      // Keep one previous draft when the first edit replaces an older gallery.
      if (replaced) localStorage.setItem(earlierKey, JSON.stringify(replaced));
      if (data === original) localStorage.removeItem(planKey);
      else localStorage.setItem(planKey, JSON.stringify({ original, plan }));
      saved = true;
    } catch {
      saved = false;
    }
    updatePending();
  }
  function previousVersion(v) {
    return shots.flatMap((s) => s.variants).find((old) => old.id === v.id);
  }
  const headlineKey = (v, os = platform) => (Object.hasOwn(v.headlines, os) ? os : 'default');
  const headline = (v) => v.headlines[headlineKey(v)];
  function changedHeadline(v) {
    return JSON.stringify(headline(previousVersion(v))) !== JSON.stringify(headline(v));
  }
  function changedPlacement(v) {
    return (
      JSON.stringify(previousVersion(v).placement[platform]) !==
      JSON.stringify(v.placement[platform])
    );
  }
  function dirtyImage(v) {
    return (
      changedPlacement(v) ||
      plan.some((group) =>
        group.variants.some(
          (item) => platform in group.position && offered(item) && changedHeadline(item)
        )
      )
    );
  }
  function currentSlide() {
    return plan.find((s) => s.id === slot);
  }
  function choose(id) {
    slot = id;
    history.replaceState(null, '', '#store/' + platform + '/' + slot);
    display();
  }
  function jump() {
    const [page, requested, focus] = location.hash.split('/');
    if (page !== '#store' && !store.classList.contains('on')) return;
    if (Object.hasOwn(devices, requested)) platform = requested;
    const groups = sequence();
    slot = groups.find((s) => s.id === focus)?.id || groups[0].id;
    display();
  }
  function selectDevice(os) {
    platform = os;
    const groups = sequence();
    choose(
      groups.find((s) => s.id === slot)?.id ||
        groups[Math.min(groups.length, device().limit) - 1].id
    );
  }
  function changePosition(delta, move) {
    const nearby = sequence();
    const neighbor = nearby[nearby.indexOf(currentSlide()) + delta];
    if (!neighbor) return;
    if (!move) return choose(neighbor.id);
    currentSlide().position[platform] += delta;
    neighbor.position[platform] -= delta;
    save();
    choose(slot);
  }
  function fillSequence() {
    const rail = $('#sequence');
    const oldScroll = rail.scrollLeft;
    rail.replaceChildren();
    rail.style.setProperty('--shot-count', sequence().length);
    for (const [index, group] of sequence().entries()) {
      const v = version(group);
      const button = document.createElement('button');
      const isAlt = index >= device().limit;
      button.className = isAlt ? 'extra' : '';
      button.setAttribute('aria-pressed', group.id === slot);
      button.setAttribute('aria-label', (isAlt ? 'Alternate' : index + 1) + ' · ' + v.name);
      button.onclick = () => choose(group.id);
      const image = new Image();
      const key = platform + '-' + v.id;
      image.src = previews.get(key)?.url || key + '.jpg';
      image.alt = '';
      image.width = device().canvas[0];
      image.height = device().canvas[1];
      image.style.height = 'auto';
      const number = document.createElement('b');
      number.textContent = isAlt ? 'Alt' : index + 1;
      if (changedHeadline(v) || changedPlacement(v)) {
        number.textContent += ' *';
        button.setAttribute('aria-label', button.getAttribute('aria-label') + ' · Edited');
      }
      button.append(image, number);
      rail.append(button);
    }
    rail.scrollLeft = oldScroll;
    const active = rail.querySelector('[aria-pressed=true]');
    const rect = active.getBoundingClientRect();
    const box = rail.getBoundingClientRect();
    if (rect.left < box.left + 2 || rect.right > box.right - 2) {
      rail.scrollLeft += rect.left - box.left - (box.width - rect.width) / 2;
    }
  }
  async function requestBody(id, signal) {
    const response = await fetch('preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: galleryVersion, platform, plan, preview: id }),
      signal,
    });
    if (response.status === 409)
      throw new Error('The gallery changed. Save your plan, reload and check the new screenshots.');
    if (response.status === 422)
      throw new Error('Try a shorter headline or lower the device to leave more room.');
    if (response.status === 400)
      throw new Error(
        'Check the headline, instructions and required text. Show Finder needs a song and distinct dates in YYYY-MM-DD format for the selected shows.'
      );
    if (!response.ok)
      throw new Error("The Mac couldn't render your edit. Save the plan and try again.");
    return response.blob();
  }
  function cancelPreview() {
    clearTimeout(timer);
    preview?.abort();
  }
  function setArtwork(url, label) {
    art.src = url;
    art.alt = label;
    $('#miniPreview').src = url;
    $('#sequence button[aria-pressed=true] img').src = url;
  }
  function displayDraft(v, url) {
    setArtwork(url, headline(v).join(' '));
    status.textContent = 'Draft preview. Download the set for full-size PNGs.';
  }
  function showArt(v) {
    cancelPreview();
    const base = platform + '-' + v.id;
    const edited = dirtyImage(v);
    $('#full').textContent = edited ? 'Original artwork' : 'Artwork PNG';
    $('#full').href = base + '.png';
    $('#original').href = 'native-' + base + '.png';
    art.width = device().canvas[0];
    art.height = device().canvas[1];
    if (!edited || previews.get(base)?.version !== headlineVersion) forget(v);
    const cached = previews.get(base);
    status.className = '';
    status.textContent = '';
    if (cached) return displayDraft(v, cached.url);
    setArtwork(base + '.jpg', headline(previousVersion(v)).join(' '));
    if (!edited) return;
    status.textContent = 'Rendering your preview…';
    const controller = new AbortController();
    preview = controller;
    timer = setTimeout(async () => {
      try {
        const blob = await requestBody(v.id, controller.signal);
        if (controller.signal.aborted) return;
        const draftUrl = URL.createObjectURL(blob);
        previews.set(base, { url: draftUrl, version: headlineVersion });
        displayDraft(v, draftUrl);
      } catch (e) {
        if (controller.signal.aborted) return;
        status.className = 'problem';
        status.textContent = e.message + ' Showing the original.';
      }
    }, 400);
  }
  // A longer headline may shrink the type everywhere. Keep other edited
  // thumbnails visible until their next full preview can use the new size.
  function changeHeadline(v) {
    headlineVersion++;
    for (const os of Object.keys(devices)) forget(v, os);
    fillSequence();
  }
  function editHeadline(v) {
    const input = $('#headline');
    const key = headlineKey(v);
    const group = currentSlide();
    const shared = Object.keys(group.position).filter(
      (os) => (!v.platforms || v.platforms.includes(os)) && headlineKey(v, os) === key
    );
    const names = new Intl.ListFormat('en').format(shared.map((os) => devices[os].name));
    $('#headlineScope').textContent =
      'Headline for ' +
      names +
      '. ' +
      (shared.includes('ipados') ? 'iPad joins both lines. ' : '') +
      'The sliders affect only ' +
      device().name +
      '.';
    input.value = headline(v).join('\n');
    input.oninput = () => {
      v.headlines[key] = input.value.split('\n').map((row) => row.trim());
      changeHeadline(v);
      save();
      showArt(v);
    };
    $('#undoArt').onclick = () => {
      const approved = previousVersion(v);
      v.headlines[key] = [...headline(approved)];
      if (approved.placement[platform]) v.placement[platform] = { ...approved.placement[platform] };
      else delete v.placement[platform];
      changeHeadline(v);
      save();
      display();
    };
  }

  function editPlacement(v) {
    const defaults = device();
    const position = v.placement[platform] ?? {
      width: defaults.width,
      bottom: defaults.bottom,
    };
    const sliders = $('#sliders');
    sliders.replaceChildren();
    for (const [key, caption, min, max] of [
      ['width', defaults.name + ' screen width', defaults.width - 5, defaults.width + 3],
      ['bottom', 'Space below', 0, 4],
    ]) {
      const label = document.createElement('label');
      const value = document.createElement('span');
      const range = document.createElement('input');
      Object.assign(range, {
        type: 'range',
        min,
        max,
        step: 0.1,
        value: position[key],
      });
      const refresh = () => (value.textContent = caption + ' · ' + position[key] + '%');
      range.oninput = () => {
        forget(v);
        position[key] = Number(range.value);
        v.placement[platform] = position;
        fillSequence();
        refresh();
        save();
        showArt(v);
      };
      refresh();
      label.append(value, range);
      sliders.append(label);
    }
  }

  function editRetake(v) {
    const fields = $('#takeFields');
    fields.replaceChildren();
    field(
      fields,
      'What to capture',
      v.instructions,
      (t) => {
        v.instructions = t;
        $('#explain').textContent = t;
        save();
      },
      5
    );
    if ('url' in v) {
      const linkHints = {
        '01-show': 'Cue “Scarlet Begonias” for the player',
        '01-footnotes': 'Use the Guster medley. Check that no contact details are visible.',
        '03-offline': 'Denver download · Use capture.py for a different show',
        '05-build': 'Keep the Cornell track numbers. Stage other picks by hand.',
        '06-shuffle': 'Keep the Cornell track numbers. Stage other picks by hand.',
        '10-sonos': 'Cue “Scarlet Begonias” for the player',
      };
      field(
        fields,
        linkHints[v.id] ? 'Relisten link · ' + linkHints[v.id] : 'Relisten link',
        v.url,
        (t) => {
          v.url = t.trim();
          save();
        },
        3
      );
    }
    if ('query' in v) {
      const prompt = v.id === '04-search' ? 'Search for' : 'Phish song · Set 2 · 20+ minutes';
      field(fields, prompt, v.query, (t) => {
        v.query = t.trim();
        save();
      });
    }
    function lines(key, title) {
      field(
        fields,
        title,
        v[key].join('\n'),
        (value) => {
          v[key] = value
            .split('\n')
            .map((t) => t.trim())
            .filter(Boolean);
          save();
        },
        4
      );
    }
    if ('showDates' in v) {
      lines('showDates', 'Shows to select · one visible date per line, YYYY-MM-DD');
    }
    lines('expect', 'Required text · one phrase per line');
    showCommands();
  }

  function showCommands() {
    const id = version(currentSlide()).id;
    const retake = $('#retake');
    const render = $('#renderCommand');
    if (!planFile) {
      retake.textContent = 'Save plan to get the command for ' + id + ' on ' + platform + '.';
      render.textContent = 'Save plan to get the render command.';
      return;
    }
    const args = ' --plan ~/Downloads/' + planFile;
    retake.textContent = 'yarn store:capture ' + id + ' --platform ' + platform + args;
    render.textContent = 'yarn store:render' + args;
  }
  function showChoices(group, v) {
    const choices = $('#versions');
    choices.replaceChildren();
    const options = group.variants.filter(offered);
    if (options.length < 2) return;
    for (const option of options) {
      const button = document.createElement('button');
      button.textContent = option.name;
      button.setAttribute('aria-pressed', v === option);
      button.onclick = () => {
        if (option.id === group.id) delete group.chosen[platform];
        else group.chosen[platform] = option.id;
        save();
        display();
      };
      choices.append(button);
    }
  }

  function describeShot(v, index, count) {
    const note = $('#deviceNote');
    note.textContent = '';
    if (v.id === '10-sonos') {
      note.textContent =
        'The rooms and their queues are examples. Retakes use the app’s Play On screen. No Sonos account or speakers are needed.';
    } else if (v.id === '05-finder') {
      note.textContent =
        'Choose Show Finder results to see the search before selection. The Cornell setlist is the other option for this slot.';
    } else if (v.id === '03-offline') {
      note.textContent =
        platform === 'android'
          ? 'The emulator is in airplane mode with Wi-Fi off.'
          : 'The simulator uses Relisten’s Always Offline Mode to play the download.';
    } else if (index >= count) {
      note.textContent =
        'Move this shot into the first ' +
        count +
        ' to include it in the ' +
        device().name +
        ' set.';
    }
  }

  function display() {
    const groups = sequence();
    const group = currentSlide();
    const index = groups.indexOf(group);
    const v = version(group);
    store.dataset.device = platform;
    store
      .querySelectorAll('[data-device]')
      .forEach((b) => b.setAttribute('aria-pressed', b.dataset.device === platform));
    fillSequence();
    updatePending();
    const count = Math.min(groups.length, device().limit);
    $('#position').textContent =
      device().name + ' · ' + (index >= count ? 'Alternate' : index + 1 + ' of ' + count);
    $('#prev').disabled = $('#earlier').disabled = index === 0;
    $('#next').disabled = $('#later').disabled = index === groups.length - 1;
    $('#subject').textContent = v.name;
    $('#explain').textContent = v.instructions;
    showChoices(group, v);
    showArt(v);
    editHeadline(v);
    editPlacement(v);
    editRetake(v);
    describeShot(v, index, count);
    $('#draftZip').textContent = 'Download ' + device().name + ' set';
  }

  store
    .querySelectorAll('[data-device]')
    .forEach((b) => (b.onclick = () => selectDevice(b.dataset.device)));
  $('#prev').onclick = () => changePosition(-1, false);
  $('#next').onclick = () => changePosition(1, false);
  $('#earlier').onclick = () => changePosition(-1, true);
  $('#later').onclick = () => changePosition(1, true);
  $('#savePlan').onclick = () => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    planFile = download('shots-' + stamp, plan);
    showCommands();
  };
  for (const link of store.querySelectorAll('[data-archive]')) {
    link.href = archivePrefix + '-' + link.dataset.archive + '.zip';
  }
  $('#draftZip').onclick = async () => {
    const name = archivePrefix + '-' + device().name + '.zip';
    const message = $('#downloadStatus');
    const button = $('#draftZip');
    button.disabled = true;
    message.textContent = 'Rendering ' + name + '…';
    try {
      const data = await requestBody();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(data);
      a.download = name;
      a.textContent = 'Open ' + name;
      message.replaceChildren(a);
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 120000);
    } catch (e) {
      message.textContent = e.message;
    } finally {
      button.disabled = false;
    }
  };
  enableZoom($, art);
  let touchX;
  art.ontouchstart = (e) => {
    touchX = e.touches.length === 1 ? e.touches[0].clientX : null;
  };
  art.ontouchend = (e) => {
    if (touchX === null || e.changedTouches.length !== 1) return;
    const distance = touchX - e.changedTouches[0].clientX;
    if (Math.abs(distance) > 50) {
      if (e.cancelable) e.preventDefault();
      changePosition(Math.sign(distance), false);
    }
  };

  document.addEventListener('keydown', (e) => {
    if (
      !store.classList.contains('on') ||
      $('#zoom').open ||
      e.target.matches('textarea,input,select')
    )
      return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      changePosition(e.key === 'ArrowRight' ? 1 : -1, false);
    }
  });
  window.addEventListener('hashchange', jump);
  jump();
}
storeGallery();
