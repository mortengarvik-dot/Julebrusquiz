(()=>{const d=document.createElement('div');d.className='snow';
for(let i=0;i<30;i++){const b=document.createElement('b');b.textContent='❄';
b.style.left=Math.random()*100+'%';b.style.fontSize=10+Math.random()*18+'px';
b.style.animationDuration=6+Math.random()*10+'s';b.style.animationDelay=-Math.random()*10+'s';d.appendChild(b)}
document.body.appendChild(d)})();
