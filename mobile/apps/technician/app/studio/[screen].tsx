import {Redirect} from 'expo-router';
import {StudioScenario} from '../../src/studio';
export default function StudioScreen(){return __DEV__?<StudioScenario/>:<Redirect href="/login"/>}
