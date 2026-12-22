param([Parameter(Mandatory)][ValidateSet('password','authorize')][string]$Mode,[switch]$Demo)
$ErrorActionPreference='Stop'
if(![Console]::IsOutputRedirected -or ![Environment]::UserInteractive){exit 3}
Add-Type -AssemblyName System.Windows.Forms
[Windows.Forms.Application]::EnableVisualStyles()
Add-Type -Name Window -Namespace VodaFit -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr GetForegroundWindow();
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetForegroundWindow(System.IntPtr handle);
'@
$rsa=[Security.Cryptography.RSA]::Create()
$key=[Convert]::FromBase64String($env:VF_DIALOG_KEY)
$read=0
$rsa.ImportSubjectPublicKeyInfo($key,[ref]$read)
if($rsa.KeySize -ne 3072 -or $read -ne $key.Length){exit 5}
$review=$env:VF_DIALOG_REVIEW
$env:VF_DIALOG_KEY=$null
$env:VF_DIALOG_REVIEW=$null
$form=[Windows.Forms.Form]::new()
$form.StartPosition='CenterScreen'
$form.FormBorderStyle='FixedDialog'
$form.ShowInTaskbar=$true
$form.TopMost=$true
$form.MaximizeBox=$false
$form.MinimizeBox=$false
$form.AutoScaleMode='Dpi'
$form.Font=[Drawing.Font]::new('Segoe UI',10)
$form.Text=if($Demo){'VodaFit | PRUEBA LOCAL - sin conexion'}else{'VodaFit | Produccion'}
$label=[Windows.Forms.Label]::new()
$box=[Windows.Forms.TextBox]::new()
$ok=[Windows.Forms.Button]::new()
$cancel=[Windows.Forms.Button]::new()
$cancel.Text='Cancelar'
$cancel.DialogResult='Cancel'
$ok.DialogResult='OK'
$form.CancelButton=$cancel
$form.Controls.AddRange(@($label,$box,$ok,$cancel))
if($Mode -eq 'password'){
  $form.Text+=' | Respaldo'
  $form.ClientSize=[Drawing.Size]::new(570,170)
  $label.SetBounds(20,15,530,48)
  $label.Text="Clave PostgreSQL de wfuxtbxrjkjtdumgylrt.$([Environment]::NewLine)Se usara en memoria para el respaldo y las operaciones aprobadas."
  $box.SetBounds(20,68,530,30)
  $box.UseSystemPasswordChar=$true
  $ok.Text='Preparar respaldo'
  $ok.Enabled=$false
  $box.Add_TextChanged({$ok.Enabled=($box.TextLength -gt 0)})
  $focus=$box
  $form.AcceptButton=$ok
  if($Demo){
    $label.Text='PRUEBA LOCAL. Clave ficticia precargada. No ingreses datos reales.'
    $box.Text='demo-password'
    $box.ReadOnly=$true
    $ok.Text='Probar respaldo ficticio'
  }
}else{
  $form.Text+=' | Confirmacion'
  $data=$review | ConvertFrom-Json
  if(!$Demo -and ($data.key -cnotmatch '^[a-f0-9]{64}$' -or $data.expires -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())){exit 5}
  $form.ClientSize=[Drawing.Size]::new(770,510)
  $label.SetBounds(20,15,730,48)
  $label.Text='Autorizar una sola vez el alta de vf_release y la publicacion del paquete en produccion?'
  $box.SetBounds(20,65,730,365)
  $box.Multiline=$true
  $box.ReadOnly=$true
  $box.ScrollBars='Vertical'
  $box.Font=[Drawing.Font]::new('Consolas',10)
  if($data.scope -eq 'close-local-incident'){
    $label.Text='Cerrar solo el incidente local verificado? Sin SQL ni publicacion.'
    $ok.Text='Cerrar incidente'
  }
  if($data.scope -eq 'release'){$label.Text='Autorizar una vez las etapas pendientes del plan de produccion?'}
  $box.Text=$review.Replace(',',", $([Environment]::NewLine)")
  if($data.scope -ne 'close-local-incident'){$ok.Text='Autorizar una vez'}
  $focus=$cancel
  $form.AcceptButton=$cancel
  if($Demo){
    $label.Text='PRUEBA LOCAL. Esta simulacion no autoriza ni publica nada.'
    $ok.Text='Probar confirmacion'
  }
}
$y=$form.ClientSize.Height-55
$cancel.SetBounds($form.ClientSize.Width-386,$y,140,36)
$ok.SetBounds($form.ClientSize.Width-236,$y,216,36)
$script:shown=$false
$script:active=$false
$script:expired=$false
$clock=[Diagnostics.Stopwatch]::StartNew()
$timer=[Windows.Forms.Timer]::new()
$timer.Interval=200
$form.Add_Shown({
  $form.WindowState='Normal'
  $form.BringToFront()
  $form.Activate()
  [void][VodaFit.Window]::SetForegroundWindow($form.Handle)
  [void]$focus.Focus()
  $timer.Start()
})
function Confirm-VodaFocus {
  if($script:shown -and !$script:active -and [VodaFit.Window]::GetForegroundWindow() -eq $form.Handle){
    $script:active=$true
    [Console]::Out.WriteLine('FOCUSED')
    [Console]::Out.Flush()
  }
}
$form.Add_Activated({Confirm-VodaFocus})
$ok.Add_Click({Confirm-VodaFocus})
$timer.Add_Tick({
  if(!$script:shown){
    if($form.Visible -and $form.WindowState -eq 'Normal' -and $form.ContainsFocus -and $focus.Focused -and
       [Windows.Forms.Screen]::FromControl($form).WorkingArea.IntersectsWith($form.Bounds)){
      $script:shown=$true
      [Console]::Out.WriteLine('VISIBLE')
      [Console]::Out.Flush()
    }elseif($clock.Elapsed.TotalSeconds -gt 10){$form.Close()}
    else{$form.Activate();[void]$focus.Focus()}
  }
  Confirm-VodaFocus
  if($clock.Elapsed.TotalSeconds -gt 355){$script:expired=$true;$form.Close()}
})
try{
  $result=$form.ShowDialog()
  if(!$script:shown){exit 3}
  if($script:expired){exit 4}
  if($result -ne 'OK'){exit 2}
  if(!$script:active){exit 3}
  if($Mode -eq 'password'){
    if(!$box.TextLength){exit 2}
    $value=$box.Text
  }elseif($Demo){$value='demo-authorize'}
  else{
    if($data.expires -le [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()){exit 4}
    $value=$data.key
  }
  $bytes=[Text.Encoding]::UTF8.GetBytes($value)
  $cipher=$rsa.Encrypt($bytes,[Security.Cryptography.RSAEncryptionPadding]::OaepSHA256)
  [Console]::Out.Write([Convert]::ToBase64String($cipher))
}finally{
  $timer.Dispose()
  if($bytes){[Array]::Clear($bytes,0,$bytes.Length)}
  $value=$null
  $box.Clear()
  $form.Dispose()
  $rsa.Dispose()
}
