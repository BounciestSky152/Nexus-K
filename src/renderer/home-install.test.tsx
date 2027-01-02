import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { HomePage, homeSpots } from './App';
import { demoSnapshot } from '../shared/demo-data';

describe('Home while a game installs', () => {
  it('puts a running install first, as the most recent game, and only while it runs', () => {
    const data = demoSnapshot();
    const running = data.downloads.find(task => task.status === 'running')!;
    const spots = homeSpots(data.games, data.downloads);
    expect(spots[0]).toMatchObject({ id: `install:${running.id}`, title: running.title, task: running });
    expect(spots[0].game).toBeUndefined();
    expect(spots.slice(1).map(spot => spot.game?.id)).toEqual(data.games.slice(0, 7).map(game => game.id));

    // An update of a library game puts that game first, once, with the install on it.
    const game = data.games[3];
    const update = { ...running, id: 'update-1', kind: 'update' as const, gameId: game.id, title: game.title };
    const updating = homeSpots(data.games, [update]);
    expect(updating[0]).toMatchObject({ id: game.id, game, task: update });
    expect(updating.filter(spot => spot.id === game.id)).toHaveLength(1);

    // Paused or waiting installs aren't active: the usual order stays.
    for (const status of ['paused', 'queued', 'complete'] as const) expect(homeSpots(data.games, [{ ...running, status }])[0].game).toBe(data.games[0]);
  });

  it('shows the game\'s own art across the spotlight, black and white until the install reaches it, and stops when it pauses', () => {
    const data = demoSnapshot();
    const running = data.downloads.find(task => task.status === 'running')!;
    running.coverUrl = 'https://example.test/box.jpg'; running.heroUrl = 'https://example.test/wide.jpg';
    const html = renderToStaticMarkup(<HomePage data={data} go={() => {}} action={() => {}} />);
    const stage = html.slice(html.indexOf('<section class="hm-stage'), html.indexOf('</section>'));
    expect(stage).toContain('Installing now');
    expect(stage).toContain(running.title);
    expect(stage).toContain(`aria-valuenow="${Math.floor(running.progress!)}"`);
    expect(stage).toContain(`>${Math.floor(running.progress!)}%</span>`);
    // The wide art fills the stage, with a black-and-white copy over the part still to come; no floating box or blurred backdrop.
    const art = stage.slice(stage.indexOf('<div class="hm-stage-art"'), stage.indexOf('<div class="hm-rail"'));
    expect(art).toContain('src="https://example.test/wide.jpg"');
    expect(art).toContain(`class="hm-bw" style="--done:${running.progress}%"`);
    expect(stage).not.toContain('hm-stage-box');
    expect(stage).not.toContain('box-art');
    // No spotlight blurb or buttons: the first screen is the art, the row of games and a caption.
    expect(stage).not.toContain('hm-play');
    expect(stage).toContain('class="hm-rail"');

    running.status = 'paused';
    const paused = renderToStaticMarkup(<HomePage data={data} go={() => {}} action={() => {}} />);
    expect(paused).not.toContain('hm-bw');
    expect(paused).not.toContain('Installing now');
    expect(paused).toContain(`<h1 class="hm-title">${data.games[0].title}</h1>`);
  });
});

describe('Home row', () => {
  it('fits up to 8 recent games beside All games, 6 on a handheld, with no Recently installed shelf', () => {
    const data = demoSnapshot();
    data.games = Array.from({ length: 12 }, (_, index) => ({ ...data.games[0], id: `game-${index}`, title: `Game ${index}` }));
    data.downloads = [];
    const html = renderToStaticMarkup(<HomePage data={data} go={() => {}} action={() => {}} />);
    expect(html.match(/class="hm-rail-tile/g)).toHaveLength(8);
    expect(html).toContain('--hm-count:9');
    expect(html).not.toContain('Recently installed');
    data.games = data.games.slice(0, 3);
    expect(renderToStaticMarkup(<HomePage data={data} go={() => {}} action={() => {}} />)).toContain('--hm-count:4');
    data.games = Array.from({ length: 12 }, (_, index) => ({ ...data.games[0], id: `game-${index}`, title: `Game ${index}` }));
    vi.stubGlobal('window', { localStorage: { getItem: (key: string) => key === 'xodus-nexus.layout' ? 'handheld' : null } });
    try {
      const handheld = renderToStaticMarkup(<HomePage data={data} go={() => {}} action={() => {}} />);
      expect(handheld.match(/class="hm-rail-tile/g)).toHaveLength(6);
      expect(handheld).toContain('--hm-count:7');
    } finally { vi.unstubAllGlobals(); }
  });
});
