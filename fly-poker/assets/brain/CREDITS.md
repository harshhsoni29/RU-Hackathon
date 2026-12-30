# Brain anatomy credits

The 3D brain in the inspection panel is a simplified drawing of real *Drosophila melanogaster* anatomy. It is an illustration of the fly’s computational sketch, not a live connectome.

## Central brain neuropils

- **Source:** BrainName neuropils on the adult JFRC2 template (Jenett, Shinomiya, Ito), served by Virtual Fly Brain and released in [VirtualFlyBrain/DrosAdultBRAINdomains](https://github.com/VirtualFlyBrain/DrosAdultBRAINdomains) / [Zenodo 21922786](https://doi.org/10.5281/zenodo.21922786).
- **Licence:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Cite:** Ito et al. (2014), *A Systematic Nomenclature for the Insect Brain*, Neuron 81(4):755–765. Template: Jenett et al. (2012), Cell Reports 2(4):991–1001.
- **What we used:** optic lobes (medulla, lobula, lobula plate), antennal lobes, lateral horns, mushroom bodies, central complex (ellipsoid body, fan-shaped body, protocerebral bridge, noduli), saddle, and gnathal ganglion. Missing right-hand surfaces were mirrored from the left. The outer hull is the simplified JFRC2 template mesh. The laminae are thin shells offset from the medullae, because this label field has no lamina.

## Ventral nerve cord

- **Source:** BANC VNC neuropil outline, via the `BANC_vnc` mesh in navis-flybrains, originally `gs://lee-lab_brain-and-nerve-cord-fly-connectome/region_outlines`.
- **Licence:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Cite:** Bates, Phelps, Kim, Yang et al. (2026), *Distributed control circuits across a brain-and-cord connectome*, Nature. Data: [DOI 10.7910/DVN/7WTH1N](https://doi.org/10.7910/DVN/7WTH1N).

## What we changed

Meshes were welded, simplified, reoriented (dorsal up, anterior forward), and packed into `anatomy.bin` (about 450 KB). Fibres, glomeruli, the cervical connective, and the five move tips are drawn at runtime so the signal can travel along anatomical tracts. The travelling lines follow the poker model’s real connections (`src/ui/brain/routes.js`), not FlyWire synapses.
