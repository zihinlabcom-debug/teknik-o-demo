import {Redirect} from 'expo-router';
import {StudioCatalog} from '../../src/studio';
export default function StudioIndex(){return __DEV__?<StudioCatalog/>:<Redirect href="/login"/>}
