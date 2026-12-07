import type { Category } from '../types';

/**
 * M1's one hand-made category. Ranks are hand-set by how well known each
 * dinosaur is (1 = everyone knows it, 7 = only a fan would). M2 replaces this
 * with lists built from public popularity data.
 *
 * Only true dinosaurs count, so flying and swimming reptiles (Pteranodon,
 * Mosasaurus, Plesiosaurus) and Dimetrodon are left out on purpose.
 */
export const dinosaurs: Category = {
  id: 'dinosaurs',
  prompt: 'Name a dinosaur',
  answers: [
    // Rank 1: household names
    { name: 'Tyrannosaurus', aliases: ['Tyrannosaurus rex', 'T. rex', 'T-rex', 'Trex', 'T rex'], rank: 1 },
    { name: 'Triceratops', aliases: [], rank: 1 },
    { name: 'Velociraptor', aliases: [], rank: 1 },
    { name: 'Stegosaurus', aliases: [], rank: 1 },
    { name: 'Brachiosaurus', aliases: [], rank: 1 },

    // Rank 2
    { name: 'Spinosaurus', aliases: [], rank: 2 },
    { name: 'Ankylosaurus', aliases: [], rank: 2 },
    { name: 'Diplodocus', aliases: [], rank: 2 },
    { name: 'Allosaurus', aliases: [], rank: 2 },
    { name: 'Brontosaurus', aliases: [], rank: 2 },

    // Rank 3
    { name: 'Apatosaurus', aliases: [], rank: 3 },
    { name: 'Parasaurolophus', aliases: [], rank: 3 },
    { name: 'Iguanodon', aliases: [], rank: 3 },
    { name: 'Pachycephalosaurus', aliases: [], rank: 3 },
    { name: 'Dilophosaurus', aliases: [], rank: 3 },
    { name: 'Gallimimus', aliases: [], rank: 3 },
    { name: 'Carnotaurus', aliases: [], rank: 3 },
    { name: 'Giganotosaurus', aliases: [], rank: 3 },

    // Rank 4
    { name: 'Argentinosaurus', aliases: [], rank: 4 },
    { name: 'Compsognathus', aliases: ['Compy'], rank: 4 },
    { name: 'Deinonychus', aliases: [], rank: 4 },
    { name: 'Oviraptor', aliases: [], rank: 4 },
    { name: 'Protoceratops', aliases: [], rank: 4 },
    { name: 'Therizinosaurus', aliases: [], rank: 4 },
    { name: 'Baryonyx', aliases: [], rank: 4 },
    { name: 'Maiasaura', aliases: ['Maiasaurus'], rank: 4 },
    { name: 'Microraptor', aliases: [], rank: 4 },
    { name: 'Utahraptor', aliases: [], rank: 4 },
    { name: 'Edmontosaurus', aliases: [], rank: 4 },

    // Rank 5
    { name: 'Albertosaurus', aliases: [], rank: 5 },
    { name: 'Styracosaurus', aliases: [], rank: 5 },
    { name: 'Megalosaurus', aliases: [], rank: 5 },
    { name: 'Kentrosaurus', aliases: [], rank: 5 },
    { name: 'Coelophysis', aliases: [], rank: 5 },
    { name: 'Plateosaurus', aliases: [], rank: 5 },
    { name: 'Psittacosaurus', aliases: [], rank: 5 },
    { name: 'Corythosaurus', aliases: [], rank: 5 },
    { name: 'Archaeopteryx', aliases: [], rank: 5 },
    { name: 'Ceratosaurus', aliases: [], rank: 5 },
    { name: 'Suchomimus', aliases: [], rank: 5 },
    { name: 'Hadrosaurus', aliases: [], rank: 5 },

    // Rank 6
    { name: 'Amargasaurus', aliases: [], rank: 6 },
    { name: 'Nigersaurus', aliases: [], rank: 6 },
    { name: 'Carcharodontosaurus', aliases: [], rank: 6 },
    { name: 'Dreadnoughtus', aliases: [], rank: 6 },
    { name: 'Mamenchisaurus', aliases: [], rank: 6 },
    { name: 'Euoplocephalus', aliases: [], rank: 6 },
    { name: 'Lambeosaurus', aliases: [], rank: 6 },
    { name: 'Troodon', aliases: [], rank: 6 },
    { name: 'Herrerasaurus', aliases: [], rank: 6 },
    { name: 'Ouranosaurus', aliases: [], rank: 6 },
    { name: 'Tarbosaurus', aliases: [], rank: 6 },
    { name: 'Deinocheirus', aliases: [], rank: 6 },
    { name: 'Cryolophosaurus', aliases: [], rank: 6 },
    { name: 'Pentaceratops', aliases: [], rank: 6 },
    { name: 'Sinosauropteryx', aliases: [], rank: 6 },

    // Rank 7: deep cuts
    { name: 'Eoraptor', aliases: [], rank: 7 },
    { name: 'Masiakasaurus', aliases: [], rank: 7 },
    { name: 'Irritator', aliases: [], rank: 7 },
    { name: 'Zuniceratops', aliases: [], rank: 7 },
    { name: 'Concavenator', aliases: [], rank: 7 },
    { name: 'Gigantoraptor', aliases: [], rank: 7 },
    { name: 'Borealopelta', aliases: [], rank: 7 },
    { name: 'Halszkaraptor', aliases: [], rank: 7 },
    { name: 'Nothronychus', aliases: [], rank: 7 },
    { name: 'Leaellynasaura', aliases: [], rank: 7 },
    { name: 'Qianzhousaurus', aliases: ['Pinocchio rex'], rank: 7 },
    { name: 'Rajasaurus', aliases: [], rank: 7 },
    { name: 'Scelidosaurus', aliases: [], rank: 7 },
    { name: 'Kosmoceratops', aliases: [], rank: 7 },
    { name: 'Yutyrannus', aliases: [], rank: 7 },
    { name: 'Bambiraptor', aliases: [], rank: 7 },
    { name: 'Yi', aliases: ['Yi qi'], rank: 7 },
  ],
};
