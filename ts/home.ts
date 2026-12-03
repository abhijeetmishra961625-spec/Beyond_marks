import { ALL_COGNITIVE_SKILLS, type ArVrScenePreset } from './models.ts';
import { loadStore } from './storage.ts';
import { mountNative3DViewer } from './webglXr.ts';

function initHomePage(): void {
  const store = loadStore();

  const studentsCount = store.students.length;
  const publishedTests = store.assessments.filter((a) => a.published).length;
  const publishedArVr = store.arVrActivities.filter((a) => a.published).length;
  const submissionsCount = store.submissions.length;

  const setStat = (id: string, val: string) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setStat('homeStatSubjects', `${studentsCount} Students`);
  setStat('homeStatTests', `${publishedTests} Published`);
  setStat('homeStatArVr', `${ALL_COGNITIVE_SKILLS.length} Skills · ${publishedArVr} Labs`);
  setStat('homeStatReports', `${submissionsCount} Saved`);

  const previewHost = document.getElementById('home3dCanvasHost');
  if (!previewHost) return;

  const viewer = mountNative3DViewer(previewHost, 'polyhedron_euler');

  const modeBtns = document.querySelectorAll<HTMLButtonElement>('[data-home-preset]');
  modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      modeBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const preset = btn.getAttribute('data-home-preset') as ArVrScenePreset;
      viewer.setPreset(preset);
    });
  });

  const explodeRange = document.getElementById('homeExplodeRange') as HTMLInputElement | null;
  explodeRange?.addEventListener('input', () => {
    viewer.setExplodeFactor(Number(explodeRange.value));
  });

  const wireCheck = document.getElementById('homeWireframeCheck') as HTMLInputElement | null;
  wireCheck?.addEventListener('change', () => {
    viewer.setWireframe(Boolean(wireCheck.checked));
  });

  const dockWrap = document.getElementById('home3dDock');
  const dockToggle = document.getElementById('home3dDockToggle');
  dockToggle?.addEventListener('click', () => {
    if (!dockWrap) return;
    const collapsed = dockWrap.classList.toggle('collapsed');
    dockToggle.textContent = collapsed ? 'Show 3D Controls' : 'Hide 3D Controls';
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initHomePage);
} else {
  initHomePage();
}
