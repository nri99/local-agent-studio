import {execFile} from 'node:child_process';import {promisify} from 'node:util';import path from 'node:path';
// Render made-up fixtures with installed .NET/GDI+, never an image or file belonging to the user.
export async function nativeImages(dir) {
 const code=String.raw`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
Add-Type -AssemblyName System.Drawing
$dir=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CAPABILITY_IMAGE_DIR))
$image=New-Object System.Drawing.Bitmap(1000,220)
$graphics=[System.Drawing.Graphics]::FromImage($image);$graphics.Clear([System.Drawing.Color]::White)
$font=New-Object System.Drawing.Font('Arial',40,[System.Drawing.FontStyle]::Bold)
$graphics.DrawString('AGENT STUDIO 2468',$font,[System.Drawing.Brushes]::Black,20,70)
$image.Save([IO.Path]::Combine($dir,'text.png'),[System.Drawing.Imaging.ImageFormat]::Png)
$image.Save([IO.Path]::Combine($dir,'small.jpg'),[System.Drawing.Imaging.ImageFormat]::Jpeg)
$graphics.Clear([System.Drawing.Color]::White)
$image.Save([IO.Path]::Combine($dir,'blank.png'),[System.Drawing.Imaging.ImageFormat]::Png)
$font.Dispose();$graphics.Dispose();$image.Dispose()
`;
 await promisify(execFile)(path.join(process.env.WINDIR||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{windowsHide:true,timeout:30000,env:{...process.env,CAPABILITY_IMAGE_DIR:Buffer.from(dir).toString('base64')}});
}
export function imagePdf(jpeg,{pages=1}={}) {
 const objects=[Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),Buffer.from(`<< /Type /Pages /Count ${pages} /Kids [${Array.from({length:pages},(_,i)=>`${5+i} 0 R`).join(' ')}] >>`),Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width 1000 /Height 220 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),jpeg,Buffer.from('\nendstream')]),Buffer.from('<< /Length 33 >>\nstream\nq 500 0 0 110 50 600 cm /Im0 Do Q\nendstream')];
 for(let i=0;i<pages;i++)objects.push(Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 3 0 R >> >> /Contents 4 0 R >>'));
 const chunks=[Buffer.from('%PDF-1.4\n')],offsets=[];let size=chunks[0].length;
 for(const [i,obj] of objects.entries()){offsets.push(size);const b=Buffer.concat([Buffer.from(`${i+1} 0 obj\n`),obj,Buffer.from('\nendobj\n')]);chunks.push(b);size+=b.length;}
 chunks.push(Buffer.from(`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF`));return Buffer.concat(chunks);
}
export async function nativeJpegInfo(file) {
 const code=String.raw`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';Add-Type -AssemblyName System.Drawing
$file=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:CAPABILITY_JPEG_FILE))
$image=[Drawing.Image]::FromFile($file)
try {@{width=$image.Width;height=$image.Height;date=[Text.Encoding]::ASCII.GetString($image.GetPropertyItem(0x9003).Value).Trim([char]0)}|ConvertTo-Json -Compress}finally{$image.Dispose()}`;
 const {stdout}=await promisify(execFile)(path.join(process.env.WINDIR||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(code,'utf16le').toString('base64')],{windowsHide:true,timeout:30000,env:{...process.env,CAPABILITY_JPEG_FILE:Buffer.from(file).toString('base64')}});
 return JSON.parse(stdout.trim());
}
