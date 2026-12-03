import React from 'react';
import {View,Text} from 'react-native';
import {Card,SectionTitle,s} from './design';
export function OwnFinancialRecords(){
 return <View style={{gap:14}}><Card><SectionTitle icon="wallet" title="Hak Ediş ve Banka Bilgileri"/><Text style={s.text}>Hak ediş ve banka hesabı işlemleri henüz kullanıma açık değil.</Text></Card></View>;
}
