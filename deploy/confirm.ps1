param([ValidateSet('password','authorize')][string]$Mode)
$ErrorActionPreference='Stop'
if(![Console]::IsOutputRedirected -or ![Console]::IsInputRedirected){exit 2}
$data=[Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -AssemblyName System.Windows.Forms
if($Mode -eq 'password'){
  $form=New-Object Windows.Forms.Form
  $form.Text='VodaFit | Respaldo y alta del historial'
  $form.ClientSize=New-Object Drawing.Size(540,150)
  $label=New-Object Windows.Forms.Label
  $label.SetBounds(15,10,510,30)
  $label.Text='Clave PostgreSQL de wfuxtbxrjkjtdumgylrt. No se guardara.'
  $box=New-Object Windows.Forms.TextBox
  $box.SetBounds(15,45,510,30)
  $box.UseSystemPasswordChar=$true
  $button=New-Object Windows.Forms.Button
  $button.SetBounds(320,90,200,35)
  $button.Text='Preparar respaldo'
  $button.DialogResult='OK'
  $form.Controls.AddRange(@($label,$box,$button))
  if($form.ShowDialog() -ne 'OK' -or !$box.Text){exit 2}
  [Console]::Out.Write($box.Text)
  $box.Clear()
  exit 0
}
if($Mode -ne 'authorize' -or $data.key -cnotmatch '^[a-f0-9]{64}$'){exit 2}
$message="Autorizar UNA vez el alta de vf_release y publicar en produccion?" + [Environment]::NewLine + ($data | ConvertTo-Json)
if([Windows.Forms.MessageBox]::Show($message,'VodaFit | PRODUCCION','YesNo','Warning','Button2') -ne 'Yes'){exit 2}
[Console]::Out.Write($data.key)
