'use strict';

const HunterAudio = (() => {
  const priorities = { click: 0, xp: 1, milestone: 2, level: 3, daily: 4, title: 5, rank: 6, monarch: 7 };
  const silent = .0001;

  function create(customAsset, mediaReady) {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    const decoded = new WeakMap();
    let context;
    let master;
    let noiseBuffer;
    let enabled = false;
    let volume = 40;
    let voice;
    let pending;

    function initialize() {
      if (context || !Audio) return context;
      context = new Audio();
      master = context.createGain();
      master.gain.value = enabled ? .72 * (volume / 100) ** 1.25 : 0;
      const limiter = context.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.knee.value = 12;
      limiter.ratio.value = 8;
      limiter.attack.value = .003;
      limiter.release.value = .14;
      master.connect(limiter).connect(context.destination);
      return context;
    }

    function arm() {
      try {
        const audio = initialize();
        if (enabled && audio?.state === 'suspended') audio.resume().catch(() => {});
      } catch {
        // Audio is optional on every input path.
      }
    }

    function stop() {
      if (!voice) return;
      const now = context.currentTime;
      voice.bus.gain.setTargetAtTime(silent, now, .012);
      for (const source of voice.sources) {
        try { source.stop(now + .055); } catch { /* Source already ended. */ }
      }
      voice = undefined;
    }

    function configure(on, nextVolume) {
      if (enabled === on && volume === nextVolume) return;
      enabled = on;
      volume = nextVolume;
      if (master) {
        const gain = enabled ? .72 * (volume / 100) ** 1.25 : 0;
        master.gain.setTargetAtTime(gain, context.currentTime, .022);
      }
      if (!enabled || volume === 0) {
        pending = undefined;
        stop();
      }
    }

    function decode(blob) {
      if (!context) return Promise.reject(new Error('Audio decoding is unavailable in this browser.'));
      if (!decoded.has(blob)) {
        const buffer = blob.arrayBuffer().then((bytes) => context.decodeAudioData(bytes)).then((result) => {
          if (!result.duration || result.duration > 12 || result.numberOfChannels > 2) {
            throw new Error('Choose a mono or stereo sound up to 12 seconds long.');
          }
          return result;
        });
        decoded.set(blob, buffer);
      }
      return decoded.get(blob);
    }

    function playVoice(kind, sample, priority) {
      stop();
      const start = context.currentTime + .008;
      const bus = context.createGain();
      bus.gain.value = 1;
      bus.connect(master);
      const sources = new Set();
      let duration = 0;

      const delay = context.createDelay(.35);
      delay.delayTime.value = .135;
      const echo = context.createGain();
      echo.gain.value = .17;
      delay.connect(echo).connect(bus);

      function sourceWithEnvelope(source, destination, at, length, peak, attack, wet = false) {
        const envelope = context.createGain();
        const when = start + at;
        envelope.gain.setValueAtTime(silent, when);
        envelope.gain.exponentialRampToValueAtTime(peak, when + attack);
        envelope.gain.exponentialRampToValueAtTime(silent, when + length);
        source.connect(envelope);
        envelope.connect(destination);
        if (wet) envelope.connect(delay);
        sources.add(source);
        source.onended = () => {
          source.disconnect();
          envelope.disconnect();
          sources.delete(source);
        };
        source.start(when);
        source.stop(when + length + .002);
        duration = Math.max(duration, at + length);
      }

      function tone(frequency, at, length, peak, { type = 'sine', end = frequency, attack = .008, wet = false } = {}) {
        const oscillator = context.createOscillator();
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(frequency, start + at);
        if (end !== frequency) oscillator.frequency.exponentialRampToValueAtTime(end, start + at + length * .67);
        sourceWithEnvelope(oscillator, bus, at, length, peak, attack, wet);
      }

      function wash(at, length, peak, frequency, end) {
        if (!noiseBuffer) {
          noiseBuffer = context.createBuffer(1, Math.ceil(context.sampleRate * .65), context.sampleRate);
          const data = noiseBuffer.getChannelData(0);
          for (let index = 0; index < data.length; index++) data[index] = Math.random() * 2 - 1;
        }
        const noise = context.createBufferSource();
        noise.buffer = noiseBuffer;
        const filter = context.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 1.2;
        filter.frequency.setValueAtTime(frequency, start + at);
        filter.frequency.exponentialRampToValueAtTime(end, start + at + length);
        filter.connect(bus);
        sourceWithEnvelope(noise, filter, at, length, peak, length * .36);
        noise.addEventListener('ended', () => filter.disconnect(), { once: true });
      }

      function bell(root, at, length, scale) {
        const partials = [[1, .25, 1], [2.16, .12, .86], [2.79, .075, .72], [4.15, .045, .61], [5.37, .024, .45]];
        for (const [harmonic, amplitude, decay] of partials) {
          tone(root * harmonic, at, length * decay, amplitude * scale, { wet: true });
        }
      }

      function notes(frequencies, spacing, length, strength) {
        frequencies.forEach((frequency, index) => {
          tone(frequency, index * spacing, length, strength, { wet: true });
          tone(frequency * 2.01, index * spacing, length * .62, strength * .26);
        });
      }

      if (sample) {
        const source = context.createBufferSource();
        source.buffer = sample;
        const length = sample.duration;
        const when = start;
        const gain = context.createGain();
        const fade = Math.min(.018, length * .24);
        gain.gain.setValueAtTime(0, when);
        gain.gain.linearRampToValueAtTime(.68, when + fade);
        gain.gain.setValueAtTime(.68, when + length - fade);
        gain.gain.linearRampToValueAtTime(0, when + length);
        source.connect(gain).connect(bus);
        sources.add(source);
        source.onended = () => {
          source.disconnect();
          gain.disconnect();
          sources.delete(source);
        };
        source.start(when);
        duration = length;
      } else {
        switch (kind) {
          case 'click':
            tone(1260, 0, .047, .12, { end: 980 });
            tone(520, 0, .056, .052, { type: 'triangle' });
            break;
          case 'xp':
            notes([708, 944, 1416], .042, .17, .13);
            break;
          case 'level':
            tone(79, .012, .24, .18, { end: 47 });
            bell(392, 0, .71, .93);
            bell(587, .14, .51, .43);
            break;
          case 'rank':
          case 'monarch': {
            const monarch = kind === 'monarch';
            const impact = monarch ? .64 : .43;
            wash(0, impact, .29, 180, 2250);
            tone(96, 0, impact + .04, .12, { end: monarch ? 840 : 550, attack: impact * .7, type: 'triangle' });
            tone(69, impact, .43, .35, { end: 35 });
            wash(impact, .31, .2, 1050, 240);
            bell(monarch ? 294 : 349, impact, 1.04, 1);
            bell(523, impact + .11, .83, .55);
            if (monarch) {
              tone(147, impact, 1.15, .12, { attack: .12, wet: true });
              bell(698, impact + .29, .88, .52);
              bell(880, impact + .44, .87, .35);
            }
            break;
          }
          case 'title':
            [440, 554.37, 659.26, 880].forEach((frequency, index) => {
              tone(frequency, index * .05, .72, .094 - index * .012, { attack: .20, wet: true });
            });
            wash(.03, .54, .12, 680, 1540);
            break;
          case 'daily':
            notes([523, 659, 784, 1047], .071, .24, .14);
            break;
          case 'milestone':
            notes([392, 523, 659], .079, .31, .13);
            break;
        }
      }
      const current = { bus, sources, priority, until: start + duration + .16 };
      voice = current;
      setTimeout(() => {
        delay.disconnect();
        echo.disconnect();
        bus.disconnect();
        if (voice === current) voice = undefined;
      }, (duration + .24) * 1000);
    }

    async function play(kind, { interrupt = false } = {}) {
      if (!enabled || !volume || !context) return 'silent';
      const priority = priorities[kind];
      if (!interrupt && (pending?.priority > priority
        || (voice?.until > context.currentTime && voice.priority > priority))) return 'busy';
      const ticket = { priority };
      pending = ticket;
      try {
        if (context.state === 'suspended') await context.resume();
        if (mediaReady && kind !== 'milestone') await mediaReady().catch(() => {});
        if (pending !== ticket || !enabled || !volume) return 'silent';
        const blob = customAsset(kind);
        let sample;
        if (blob) {
          try { sample = await decode(blob); } catch { /* Fall back to the built-in effect. */ }
          if (customAsset(kind) !== blob) sample = undefined;
        }
        if (pending !== ticket || !enabled || !volume || context.state !== 'running') return 'silent';
        playVoice(kind, sample, priority);
        return sample ? 'custom' : 'built-in';
      } catch {
        return 'silent';
      } finally {
        if (pending === ticket) pending = undefined;
      }
    }

    return { arm, configure, decode, play, supported: Boolean(Audio) };
  }

  return { create };
})();
