// Stub para los tests de jsdom: lucide-react-native importa react-native-svg,
// que a su vez importa react-native (Flow) y vitest no puede parsearlo.
// Los tests verifican comportamiento, no íconos.
import { createElement } from "react";

const Icon = () => createElement("span");

export const ArrowLeft = Icon;
export const ArrowDownLeft = Icon;
export const ArrowUpRight = Icon;
export const Clock = Icon;
export const Coins = Icon;
export const History = Icon;
export const RefreshCw = Icon;
export const Ban = Icon;
export const UserMinus = Icon;
export const BarChart3 = Icon;
export const Bell = Icon;
export const Calendar = Icon;
export const Check = Icon;
export const Crown = Icon;
export const FileUp = Icon;
export const Gem = Icon;
export const ChevronDown = Icon;
export const Compass = Icon;
export const EllipsisVertical = Icon;
export const FileText = Icon;
export const Gift = Icon;
export const Hash = Icon;
export const Image = Icon;
export const Lock = Icon;
export const LogOut = Icon;
export const Mic = Icon;
export const MicOff = Icon;
export const MonitorOff = Icon;
export const MonitorUp = Icon;
export const PhoneOff = Icon;
export const VideoOff = Icon;
export const MessageSquare = Icon;
export const Phone = Icon;
export const Pin = Icon;
export const Sparkles = Icon;
export const Play = Icon;
export const Plus = Icon;
export const Search = Icon;
export const Send = Icon;
export const Shield = Icon;
export const SlidersHorizontal = Icon;
export const Smile = Icon;
export const Users = Icon;
export const Video = Icon;
export const Volume2 = Icon;
export const VolumeX = Icon;
export const X = Icon;

export const Eye = Icon;
export const EyeOff = Icon;
