// Excavadora 970 TOP - aproximacion visual de la fotografia
// Unidades mm; frente +X, lado de cabina -Y.
/* [Articulaciones] */
J1=0; // [-180:1:180]
J2=55; // [0:1:85]
J3=-110; // [-145:1:-15]
J4=-35; // [-100:1:70]
animar=false;
/* [Modelo] */
escala=1;
detalles=true;
/* [Hidden] */
$fn=40;
yellow=[1,.59,.035]; dark=[.13,.14,.14]; steel=[.42,.44,.43]; glass=[.13,.22,.25]; chrome=[.72,.74,.75];
a=animar?35*sin(360*$t):J1;
b=animar?48+20*sin(360*$t):J2;
c=animar?-95+25*cos(360*$t):J3;
d=animar?-30+35*sin(720*$t):J4;
L=51; M=43;
module roundbox(s,r=2){ hull() for(x=[r,s[0]-r],y=[r,s[1]-r],z=[r,s[2]-r]) translate([x,y,z]) sphere(r); }
module plate(p,w){rotate([90,0,0]) linear_extrude(height=w,center=true) polygon(p);}
module axle(r,w){rotate([90,0,0]) cylinder(r=r,h=w,center=true);}
module pin(p,w=12,r=2.5){translate(p){color(steel) axle(r,w); color(chrome) for(y=[-w/2,w/2]) translate([0,y,0]) axle(r*.65,.7);}}
module capsule(r,w){hull() for(x=[-27,27]) translate([x,0,0]) axle(r,w);}
module track(){
 color(dark) difference(){capsule(12,15);capsule(9,17);}
 color(steel) capsule(8.6,10);
 for(x=[-27,27]) translate([x,0,0]){color(dark) axle(9,16);color(steel) axle(6.8,17);color(chrome) axle(2,18);}
 for(x=[-18,-9,0,9,18]) translate([x,0,-5]){color(dark) axle(4,13);color(steel) axle(2.4,14);}
 color([.28,.29,.27]) translate([-23,-8,-5]) roundbox([46,16,10],1);
 if(detalles){
 for(x=[-24:4:24],z=[-12,12]) color(dark) translate([x,0,z]) cube([3.5,16.5,1.8],center=true);
 for(side=[-1,1],ang=[-90:18:90]) color(dark) translate([side*(27+12*cos(ang)),0,12*sin(ang)]) rotate([0,-side*ang,0]) cube([1.8,16.5,3.5],center=true);
 for(x=[-17,-6,6,17],y=[-8.4,8.4]) color(steel) translate([x,y,0]) cube([3,1,6],center=true);
 }}
module base(){for(y=[-15,15]) translate([0,y,13]) track();color(dark) translate([-24,-10,10]) roundbox([48,20,17],2);color(steel) translate([0,0,26]) cylinder(r=15,h=4);color(dark) translate([0,0,30]) cylinder(r=12,h=3);}
module cabin(){
 color([.91,.91,.86]) translate([-4,-20,2]) roundbox([23,17,28],2);
 // parabrisas, puerta y ventana posterior
 color(glass) translate([19.05,-18,9]) cube([.7,13,17]);
 color(glass) translate([1,-20.15,13]) cube([12,.7,13]);
 color(glass) translate([14,-20.15,13]) cube([3,.7,13]);
 color(glass) translate([-4.1,-17,13]) cube([.6,10,12]);
 color(steel) translate([-5,-21,29]) roundbox([25,19,2],.8);
 color(dark) for(y=[-18:3:-6]) translate([20,y,8]) cube([1.2,1,19]);
 color(dark) for(z=[8,27]) translate([20,-19,z]) cube([1.4,15,1.2]);
 color(dark) translate([11,-21,9]) cube([4,1,1.5]);
 color(yellow) translate([3,-11,31]) cylinder(r=2,h=2);
}
module body(){
 color(steel) translate([-37,-22,0]) roundbox([64,44,4],1.5);
 color(yellow) translate([-37,-21,4]) roundbox([34,42,23],4);
 color(yellow) translate([-7,0,4]) roundbox([30,21,21],2);
 color(dark) translate([-31,-16,26]) roundbox([24,31,5],2);
 color(steel) translate([-32,-16,30]) roundbox([25,31,2],.8);
 for(y=[-21.1,21.1]){
 color(dark) translate([-34,y,18]) cube([29,.6,2]);
 for(z=[8:2.5:15]) color(dark) translate([-33,y,z]) cube([4,.8,1]);
 color(dark) translate([-22,y,9]) rotate([90,0,y>0?180:0]) linear_extrude(.5) text("970",size=6,halign="center",font="Liberation Sans:style=Bold");
 }
 for(x=[-29:4:-9]) color(dark) translate([x,1,32]) cube([2,19,.7],center=true);
 color(dark) translate([-30,13,29]) cylinder(r=1.6,h=6);
 cabin();
 for(y=[-4,4]) color(yellow) translate([19,y,5]) plate([[0,0],[8,0],[8,10],[3,12],[-2,8]],3);
}
function vrot(p,t)=[p[0]*cos(t)-p[2]*sin(t),p[1],p[0]*sin(t)+p[2]*cos(t)];
module rz(t){rotate([0,-t,0]) children();}
module rod(p,q,r){hull(){translate(p) sphere(r);translate(q) sphere(r);}}
module piston(p,q){m=p+(q-p)*.58;color(steel) rod(p,m,2.3);color(chrome) rod(m,q,1.2);pin(p,5,1.6);pin(q,5,1.6);}
module boom(){color(yellow) plate([[-4,-5],[8,-7],[20,-2],[35,-3],[51,-5],[55,0],[51,6],[35,8],[20,10],[8,5],[-4,5]],9);pin([0,0,0],12,3.5);pin([L,0,0],12,3.4);color(dark) translate([27,-5,1]) cube([7,2,5],center=true);}
module stick(){color(yellow) plate([[-9,-5],[3,-6],[20,-4],[43,-3],[47,0],[43,4],[20,5],[3,6],[-9,5]],7);pin([0,0,0],11,3);pin([M,0,0],10,2.5);}
module bucket(){
 outer=[[-5,-3],[5,-7],[15,-6],[23,0],[25,9],[20,15],[4,13],[-5,5]];
 inner=[[-2,-1],[6,-4],[14,-3],[20,2],[22,9],[18,16],[4,16],[-2,4]];
 color(steel) difference(){plate(outer,17);plate(inner,13);}
 color(steel) for(y=[-6,-3,0,3,6]) translate([22,y,9]) rotate([0,-20,0]) cube([7,2,2.2],center=true);
 for(y=[-9,9]) color(chrome) translate([6,y,2]) axle(2,.8);
 pin([0,0,0],19,2.4);
}
module arm(){
 p=[23,5,12]; e=p+vrot([L,0,0],b); tip=e+vrot([M,0,0],b+c);
 translate(p) rz(b){boom();translate([L,0,0]) rz(c){stick();translate([M,0,0]) rz(d) bucket();}}
 piston([12,5,5],p+vrot([23,0,-5],b));
 piston(p+vrot([24,0,6],b),e+vrot([-7,0,4],b+c));
 piston(e+vrot([19,0,4],b+c),tip+vrot([3,0,5],b+c+d));
}
scale([escala,escala,escala]){base();translate([0,0,33]) rotate([0,0,a]){body();arm();}}
