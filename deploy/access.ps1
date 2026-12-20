param([ValidateSet('configure','read','test','production','read-production')] [string]$Mode='configure')
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$folder=Join-Path $env:LOCALAPPDATA 'VodaFit-Actualizaciones'
$file=Join-Path $folder 'testing-preview.dpapi'
$prod=$Mode -in 'production','read-production'
if($prod){$file=Join-Path $folder 'wfuxtbxrjkjtdumgylrt.read.dpapi'}
$scope=[Security.Cryptography.DataProtectionScope]::CurrentUser
function Protect-VodaFit([string]$Value) {
  [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($Value),$null,$scope)
}
function Open-VodaFit([byte[]]$Value) {
  [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($Value,$null,$scope))
}
if($Mode -eq 'test'){
  $sample=[guid]::NewGuid().ToString()
  [byte[]]$sealed=Protect-VodaFit $sample
  if((Open-VodaFit $sealed) -cne $sample){exit 1}
  Write-Output 'DPAPI OK'
  exit 0
}
if($Mode -in 'read','read-production'){
  if(!(Test-Path -LiteralPath $file)){exit 2}
  if(![Console]::IsOutputRedirected){exit 3}
  [Console]::Out.Write((Open-VodaFit ([IO.File]::ReadAllBytes($file))))
  exit 0
}
Add-Type -AssemblyName System.Windows.Forms
[Windows.Forms.Application]::EnableVisualStyles()
$form=New-Object Windows.Forms.Form
$form.Text='VodaFit | Accesos de Testing y Preview'
$form.ClientSize=New-Object Drawing.Size(540,246)
$form.StartPosition='CenterScreen'
$form.FormBorderStyle='FixedDialog'
$form.MaximizeBox=$false
function Add-VodaField([int]$y,[string]$title){
  $label=New-Object Windows.Forms.Label
  $label.Text=$title
  $label.SetBounds(18,$y,505,22)
  $box=New-Object Windows.Forms.TextBox
  $box.UseSystemPasswordChar=$true
  $box.SetBounds(18,($y+23),503,26)
  $form.Controls.AddRange(@($label,$box))
  return $box
}
if($prod){
  $form.Text='VodaFit | Solo lectura de produccion'
  $token=Add-VodaField 16 'Supabase | Solo wfuxtbxrjkjtdumgylrt | Database: Read only'
  $confirm=New-Object Windows.Forms.CheckBox
  $confirm.Text='Confirme un unico proyecto y solo lectura de Database.'
  $confirm.SetBounds(18,84,505,38)
  $save=New-Object Windows.Forms.Button
  $save.Text='Guardar cifrado'
  $save.SetBounds(340,166,180,36)
  $save.Add_Click({
    if(!$confirm.Checked -or $token.Text -cnotmatch '^sbp_[a-zA-Z0-9_-]{15,}$'){return}
    [void][IO.Directory]::CreateDirectory($folder)
    $value=@{project='wfuxtbxrjkjtdumgylrt';production=$token.Text}|ConvertTo-Json -Compress
    [IO.File]::WriteAllBytes($file,(Protect-VodaFit $value))
    $token.Clear()
    $form.DialogResult='OK'
  })
  $form.Controls.AddRange(@($confirm,$save))
  if($form.ShowDialog() -ne 'OK'){exit 2}
  exit 0
}
$testing=Add-VodaField 16 'Supabase | Solo VodaFit Testing - Database: Read only'
$preview=Add-VodaField 80 'Vercel | gym-voda - Protection Bypass for Automation'
$note=New-Object Windows.Forms.Label
$note.Text='Se guardan cifrados para este usuario de Windows. No ingreses contrasenas.'
$note.SetBounds(18,144,505,34)
$button=New-Object Windows.Forms.Button
$button.Text='Guardar cifrados'
$button.SetBounds(340,190,180,36)
$button.Add_Click({
  if($testing.Text -notmatch '^sbp_[a-zA-Z0-9_-]{15,}$' -or $preview.Text -notmatch '^[a-zA-Z0-9_-]{16,}$'){
    $note.Text='Revisa los dos valores. No se guardaron cambios.'
    return
  }
  $payload=@{testing=$testing.Text;preview=$preview.Text} | ConvertTo-Json -Compress
  [void][IO.Directory]::CreateDirectory($folder)
  [IO.File]::WriteAllBytes($file,(Protect-VodaFit $payload))
  $form.DialogResult='OK'
})
$form.Controls.AddRange(@($note,$button))
if($form.ShowDialog() -ne 'OK'){exit 2}
