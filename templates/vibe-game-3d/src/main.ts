// Vertal Game Kit 3D · entry (engine file, do not edit). The game itself lives in src/game/.
import { boot } from "./engine/game";
import { config } from "./game/config";
import { story } from "./game/story";
import { world } from "./game/world";

document.title = config.title;
boot({ config, world, story });
