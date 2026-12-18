// The parts of react-native-reanimated the screens use, without animation, for tests. View is
// exported both ways, because a module filled in with these has no __esModule mark, so its default
// import is the module itself.
import { View } from 'react-native';

const animation = { delay: () => animation, duration: () => animation, springify: () => animation, damping: () => animation };

export default { View };
export { View };
export const FadeIn = animation;
export const FadeInDown = animation;
export const FadeInUp = animation;
export const SlideInDown = animation;
export const ZoomIn = animation;
/** Whether the phone asks for reduced motion; a test can say yes. */
export const reducedMotion = { on: false };
export const useReducedMotion = () => reducedMotion.on;
