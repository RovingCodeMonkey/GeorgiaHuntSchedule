resource "aws_lightsail_key_pair" "owner" {
  name       = "ga-hunts-owner"
  public_key = var.owner_public_key
}

# NEVER create_before_destroy here. Terraform's default, destroy and then create, is what keeps two servers from copying
# their databases to the same place in S3 at once, which would ruin the copy.
resource "aws_lightsail_instance" "app" {
  name              = "ga-hunts"
  availability_zone = var.availability_zone
  blueprint_id      = "ubuntu_24_04"
  bundle_id         = var.bundle_id
  ip_address_type   = "ipv4"
  key_pair_name     = aws_lightsail_key_pair.owner.name

  # One line, and nothing secret: Lightsail has been seen to run only the first line of a longer script, and every
  # program on the server can read this.
  user_data = join(" ", [
    "echo ${base64encode(file("${path.module}/bootstrap.sh"))} | base64 -d >/root/bootstrap.sh &&",
    "bash /root/bootstrap.sh '${var.deploy_public_key}'",
  ])

  # A new key keeps its pair's name, and the old one would go on opening this server.
  lifecycle {
    replace_triggered_by = [aws_lightsail_key_pair.owner.public_key]
  }
}

# Both of these name the server, and a new server has the old one's name. Without replace_triggered_by, Terraform would see
# nothing to change and leave a rebuilt server without its address and with Lightsail's own firewall.
resource "aws_lightsail_static_ip_attachment" "app" {
  static_ip_name = "ga-hunts" # from ../base
  instance_name  = aws_lightsail_instance.app.name

  lifecycle {
    replace_triggered_by = [aws_lightsail_instance.app.arn]
  }
}

resource "aws_lightsail_instance_public_ports" "app" {
  instance_name = aws_lightsail_instance.app.name

  # SSH is open to everyone because GitHub's runners have no fixed addresses: keys only, and fail2ban (bootstrap.sh).
  # UDP 443 stays shut, so Caddy has HTTP/3 off.
  dynamic "port_info" {
    for_each = [22, 80, 443]
    content {
      protocol  = "tcp"
      from_port = port_info.value
      to_port   = port_info.value
      cidrs     = ["0.0.0.0/0"]
    }
  }

  lifecycle {
    replace_triggered_by = [aws_lightsail_instance.app.arn]
  }
}
