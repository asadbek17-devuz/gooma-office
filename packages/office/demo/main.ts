import { createOffice, startDemoSimulator } from '../src/index';

const el = document.getElementById('office')!;
createOffice(el).then((office) => {
  office.onAgentClick((id) => console.log('agent bosildi:', id));
  startDemoSimulator(office);
});
