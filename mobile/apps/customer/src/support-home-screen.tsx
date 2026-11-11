import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { c, go, Icon } from './design';
import { RequestBrandPage } from './request-brand-ui';
import { SupportHero } from './support-hero';
import { SupportIcon } from './support-icons';
import { supportMenu } from './support-flow-presentation';

export function SupportHomeScreen() {
  return <RequestBrandPage title="Destek"><View testID="support-home-welcome" style={l.welcome}><SupportHero /><View style={l.welcomeCopy}><Icon name="headphones" size={58} color="#EEA66C" /><View style={{flex:1,gap:8}}><Text style={l.title}>Yanınızdayız</Text><Text style={l.description}>Sorularınız, talepleriniz ve destek ihtiyaçlarınız için bize ulaşabilirsiniz.</Text></View></View></View>
    <View testID="support-home-menu" style={{gap:10}}>{supportMenu.map(item=><Pressable key={item.screen} testID={`support-home-${item.screen}`} accessibilityRole="button" accessibilityLabel={item.label} onPress={()=>go(item.screen)} style={({pressed})=>[l.row,pressed&&{opacity:.75}]}><SupportIcon name={item.icon} size={30} /><Text style={l.label}>{item.label}</Text><Icon name="arrow" size={19} /></Pressable>)}</View>
    <Pressable accessibilityRole="button" accessibilityLabel="Uygulama Hakkında" onPress={()=>go('about')} style={{minHeight:44,alignItems:'center',justifyContent:'center'}}><Text style={{color:c.muted,fontSize:13}}>Uygulama Hakkında</Text></Pressable>
  </RequestBrandPage>;
}
const l=StyleSheet.create({welcome:{overflow:'hidden',borderRadius:24,backgroundColor:c.navy,minHeight:166},welcomeCopy:{padding:20,flexDirection:'row',alignItems:'center',gap:17,minHeight:166},title:{fontSize:24,lineHeight:30,fontWeight:'700',color:'white'},description:{fontSize:13,lineHeight:20,color:'#EDF3F7'},row:{minHeight:72,padding:15,flexDirection:'row',alignItems:'center',gap:13,backgroundColor:'white',borderRadius:18,borderWidth:1,borderColor:'#E2E8EE'},label:{flex:1,fontSize:16,lineHeight:23,fontWeight:'700',color:c.ink}});
