output "ip_address" {
  value = aws_lightsail_static_ip_attachment.app.ip_address
}

output "instance_name" {
  description = "For `aws lightsail get-instance-access-details`, which tells the workflows the server's SSH host key."
  value       = aws_lightsail_instance.app.name
}

output "made_together" {
  description = "A rebuild must change all three (tests/rebuild.tftest.hcl)."
  value = {
    server   = aws_lightsail_instance.app.arn
    address  = aws_lightsail_static_ip_attachment.app.id
    firewall = aws_lightsail_instance_public_ports.app.id
  }
}
