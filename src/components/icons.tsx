import {
  ArrowLeft,
  Ban,
  BarChart3,
  Bell,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  Crown,
  EllipsisVertical,
  Eye,
  EyeOff,
  FileText,
  Gift,
  Hash,
  Image as ImageGlyph,
  Heart,
  Lock,
  LogOut,
  Mic,
  Pencil,
  MicOff,
  MessageSquare,
  MonitorOff,
  MonitorUp,
  Phone,
  PhoneOff,
  Pin,
  Play,
  Plus,
  Search,
  Send,
  Shield,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Users,
  UserMinus,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react-native';

import { colors } from '../theme';

export interface IconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

const defaults = {
  color: colors.textSecondary,
  strokeWidth: 1.35,
};

export function HashIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Hash color={color} size={size} strokeWidth={strokeWidth} />;
}

export function SearchIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Search color={color} size={size} strokeWidth={strokeWidth} />;
}

export function BellIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Bell color={color} size={size} strokeWidth={strokeWidth} />;
}

export function UsersIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Users color={color} size={size} strokeWidth={strokeWidth} />;
}

export function PlusIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Plus color={color} size={size} strokeWidth={strokeWidth} />;
}

export function ChevronDownIcon({ size = 14, color = colors.textTertiary, strokeWidth = 1.05 }: IconProps) {
  return <ChevronDown color={color} size={size} strokeWidth={strokeWidth} />;
}

export function XIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <X color={color} size={size} strokeWidth={strokeWidth} />;
}

export function FileTextIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <FileText color={color} size={size} strokeWidth={strokeWidth} />;
}

export function SparklesIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Sparkles color={color} size={size} strokeWidth={strokeWidth} />;
}

export function HeartIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Heart color={color} size={size} strokeWidth={strokeWidth} />;
}

export function ArrowLeftIcon({ size = 20, color = defaults.color, strokeWidth = 1.5 }: IconProps) {
  return <ArrowLeft color={color} size={size} strokeWidth={strokeWidth} />;
}

export function EllipsisVerticalIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <EllipsisVertical color={color} size={size} strokeWidth={strokeWidth} />;
}

export function PhoneIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Phone color={color} size={size} strokeWidth={strokeWidth} />;
}

export function VideoIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Video color={color} size={size} strokeWidth={strokeWidth} />;
}

export function SendIcon({ size = 16, color = colors.textStrong, strokeWidth = 1.6 }: IconProps) {
  return <Send color={color} size={size} strokeWidth={strokeWidth} />;
}

export function SmileIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Smile color={color} size={size} strokeWidth={strokeWidth} />;
}

export function CrownIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Crown color={color} size={size} strokeWidth={strokeWidth} />;
}

export function LockIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Lock color={color} size={size} strokeWidth={strokeWidth} />;
}

export function GiftIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Gift color={color} size={size} strokeWidth={strokeWidth} />;
}

export function LogOutIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <LogOut color={color} size={size} strokeWidth={strokeWidth} />;
}

export function PollIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <BarChart3 color={color} size={size} strokeWidth={strokeWidth} />;
}

export function PencilIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Pencil color={color} size={size} strokeWidth={strokeWidth} />;
}

export function CheckIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Check color={color} size={size} strokeWidth={strokeWidth} />;
}

export function BanIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Ban color={color} size={size} strokeWidth={strokeWidth} />;
}

export function UserMinusIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <UserMinus color={color} size={size} strokeWidth={strokeWidth} />;
}

export function PinIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Pin color={color} size={size} strokeWidth={strokeWidth} />;
}

export function MessageSquareIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <MessageSquare color={color} size={size} strokeWidth={strokeWidth} />;
}

export function ShieldIcon({ size = 16, color = defaults.color, strokeWidth = 1.2 }: IconProps) {
  return <Shield color={color} size={size} strokeWidth={strokeWidth} />;
}

export function VolumeIcon({ size = 16, color = colors.textTertiary, strokeWidth = 1.2 }: IconProps) {
  return <Volume2 color={color} size={size} strokeWidth={strokeWidth} />;
}

export function SlidersIcon({ size = 16, color = colors.textTertiary, strokeWidth = 1.4 }: IconProps) {
  return <SlidersHorizontal color={color} size={size} strokeWidth={strokeWidth} />;
}

export function CalendarIcon({ size = 16, color = colors.textSecondary, strokeWidth = 1.2 }: IconProps) {
  return <Calendar color={color} size={size} strokeWidth={strokeWidth} />;
}

export function CameraIcon({ size = 24, color = colors.textStrong, strokeWidth = 1.5 }: IconProps) {
  return <Camera color={color} size={size} strokeWidth={strokeWidth} />;
}

/** Controles de la barra de voz (como en web: solo iconos, el nombre accesible va en el boton). */
export function MicIcon({ size = 20, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Mic color={color} size={size} strokeWidth={strokeWidth} />;
}

export function MicOffIcon({ size = 20, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <MicOff color={color} size={size} strokeWidth={strokeWidth} />;
}

export function VideoOffIcon({ size = 20, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <VideoOff color={color} size={size} strokeWidth={strokeWidth} />;
}

export function MonitorUpIcon({ size = 20, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <MonitorUp color={color} size={size} strokeWidth={strokeWidth} />;
}

export function MonitorOffIcon({ size = 20, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <MonitorOff color={color} size={size} strokeWidth={strokeWidth} />;
}

export function PhoneOffIcon({ size = 20, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <PhoneOff color={color} size={size} strokeWidth={strokeWidth} />;
}

export function VolumeXIcon({ size = 16, color = colors.textTertiary, strokeWidth = 1.2 }: IconProps) {
  return <VolumeX color={color} size={size} strokeWidth={strokeWidth} />;
}

export function ImageIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <ImageGlyph color={color} size={size} strokeWidth={strokeWidth} />;
}

export function PlayIcon({ size = 18, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Play color={color} fill={color} size={size} strokeWidth={strokeWidth} />;
}

export function EyeIcon({ size = 20, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <Eye color={color} size={size} strokeWidth={strokeWidth} />;
}

export function EyeOffIcon({ size = 20, color = defaults.color, strokeWidth = defaults.strokeWidth }: IconProps) {
  return <EyeOff color={color} size={size} strokeWidth={strokeWidth} />;
}
